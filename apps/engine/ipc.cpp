// SPDX-License-Identifier: GPL-2.0-or-later
#include "ipc-auth.hpp"
#include "engine.hpp"
#ifdef _WIN32
#include "ipc-windows.hpp"
#else
#include "ipc-unix.hpp"
#include <poll.h>
#endif
#include <util/platform.h>
#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <memory>
#include <mutex>
#include <thread>

namespace stream3::engine {
namespace ipc {
using namespace std::chrono_literals;
using Clock = std::chrono::steady_clock;
using Frame = std::shared_ptr<const std::string>;
constexpr int protocol = 1;
constexpr size_t maxFrame = 8 * 1024 * 1024;
constexpr size_t maxPeers = 16;
constexpr size_t maxJobs = 8;
constexpr size_t transferBudget = 512 * 1024;
constexpr auto deadline = 30s;

Handle guard;
std::string endpoint;

Frame encode(const Json &value) {
  auto text = value.dump();
  if (text.empty() || text.size() > maxFrame)
    throw std::runtime_error("Engine response exceeds limit");
  const auto size = text.size();
  text.insert(0, 4, '\0');
  for (int i = 0; i < 4; ++i)
    text[i] = static_cast<char>(size >> (24 - i * 8));
  return std::make_shared<const std::string>(std::move(text));
}

Json decode(const std::string &text) {
  size_t count = 0;
  auto data = Json::parse(text, [&](int depth, Json::parse_event_t, Json &) {
    if (++count > 262144 || depth > 64)
      throw std::runtime_error("Invalid engine packet");
    return true;
  });
  if (!data.is_object())
    throw std::runtime_error("Expected engine packet");
  return data;
}

uint32_t unsignedField(const Json &data, const char *name) {
  const auto &field = data.at(name);
  if (!field.is_number_unsigned() || field.get<uint64_t>() > UINT32_MAX)
    throw std::runtime_error("Invalid engine packet number");
  return field.get<uint32_t>();
}

uint32_t eventMask(std::string_view name) {
  // Shared subscription categories from the automation event catalog.
  if (name == "InputVolumeMeters")
    return 1u << 16;
  if (name == "InputActiveStateChanged")
    return 1u << 17;
  if (name == "InputShowStateChanged")
    return 1u << 18;
  if (name == "SceneItemTransformChanged")
    return 1u << 19;
  if (name.starts_with("SceneItem"))
    return 1u << 7;
  if (name.starts_with("SceneTransition") || name.starts_with("CurrentSceneTransition"))
    return 1u << 4;
  if (name.starts_with("Scene") || name.starts_with("CurrentProgram") || name.starts_with("CurrentPreview"))
    return 1u << 2;
  if (name.starts_with("Input"))
    return 1u << 3;
  if (name.starts_with("SourceFilter"))
    return 1u << 5;
  if (name.starts_with("Record") || name.starts_with("Stream") || name.starts_with("Replay"))
    return 1u << 6;
  if (name.starts_with("MediaInput"))
    return 1u << 8;
  if (name == "StudioModeStateChanged" || name == "ScreenshotSaved")
    return 1u << 10;
  return 1u;
}

struct Event {
  std::string name;
  Json data;
};
struct Inbox {
  std::mutex mutex;
  std::deque<Event> events;
  bool running{};
  bool overflow{};
} inbox;

struct Peer {
  Handle stream;
  std::string challenge{randomToken<32>()};
  Clock::time_point accepted{Clock::now()};
  Clock::time_point reading{}, writing{};
  std::string input;
  size_t length{};
  std::deque<Frame> output;
  size_t offset{}, queued{};
  uint32_t lastId{}, mask{};
  bool closed{};

  explicit Peer(Handle socket) : stream(std::move(socket)) {
    push(encode({{"protocol", protocol}, {"challenge", challenge}}));
  }

  void push(Frame frame) {
    if (closed)
      return;
    if (!frame || output.size() >= 256 || queued + frame->size() > maxFrame * 2) {
      closed = true;
      return;
    }
    if (output.empty())
      writing = Clock::now();
    queued += frame->size();
    output.push_back(std::move(frame));
  }

  void flush() {
    size_t budget = transferBudget;
    while (!closed && budget && !output.empty()) {
      const auto &text = *output.front();
      const int n = sendSome(stream, text.data() + offset, std::min(budget, text.size() - offset));
      if (n < 0)
        closed = true;
      if (n <= 0)
        break;
      budget -= n;
      offset += n;
      queued -= n;
      if (offset == text.size()) {
        output.pop_front();
        offset = 0;
        writing = Clock::now();
      }
    }
  }

  // Accumulate bytes actually received, not a peer-supplied allocation.
  std::optional<std::string> readFrame(size_t &budget) {
    std::array<char, 65536> block;
    while (budget) {
      const auto remaining = (length ? length : 4) - input.size();
      const int n = receive(stream, block.data(), std::min({budget, remaining, block.size()}));
      if (n < 0)
        closed = true;
      if (n <= 0)
        break;
      if (!length && input.empty())
        reading = Clock::now();
      input.append(block.data(), static_cast<size_t>(n));
      budget -= n;
      if (!length && input.size() == 4) {
        for (unsigned char c : input)
          length = (length << 8) | c;
        input.clear();
        if (!length || length > (challenge.empty() ? maxFrame : 1024u)) {
          closed = true;
          break;
        }
      } else if (length && input.size() == length) {
        length = 0;
        return std::exchange(input, {});
      }
    }
    return std::nullopt;
  }

  bool expired() const {
    const auto now = Clock::now();
    return (!challenge.empty() && now - accepted > 5s) ||
           ((length || !input.empty()) && now - reading > deadline) ||
           (!output.empty() && now - writing > deadline);
  }
};

Frame rejection(uint32_t id, int code, const std::string &message) {
  return encode({{"id", id}, {"error", {{"code", code}, {"message", message}}}});
}

struct Job {
  std::weak_ptr<Peer> peer;
  uint32_t id;
  std::string method;
  Json data;
  size_t bytes;
};

Frame execute(const Job &job, bool *retiring = nullptr) {
  try {
    auto result = dispatch(job.method, job.data);
    if (retiring && job.method == "retireEngine" && result.value("success", false))
      *retiring = true;
    return encode({{"id", job.id}, {"result", std::move(result)}});
  } catch (const RequestError &error) {
    return rejection(job.id, error.code, error.what());
  }
}

// Only image-store operations and GPU readback may run off the engine thread.
// Completion never keeps a disconnected socket alive or targets a new owner.
struct Worker {
  struct Completion {
    std::weak_ptr<Peer> peer;
    Frame frame;
  };
  std::mutex mutex;
  std::condition_variable ready;
  std::deque<Job> jobs;
  std::deque<Completion> results;
  bool stopping{};
  size_t bytes{}, outstanding{}, responseBytes{};
  std::jthread thread;

  Worker() : thread([this] { run(); }) {}
  ~Worker() {
    {
      std::lock_guard lock(mutex);
      stopping = true;
    }
    ready.notify_one();
    thread.join();
  }

  bool submit(Job &job) {
    std::lock_guard lock(mutex);
    if (outstanding >= maxJobs || bytes + job.bytes > maxFrame)
      return false;
    ++outstanding;
    bytes += job.bytes;
    jobs.emplace_back(std::move(job));
    ready.notify_one();
    return true;
  }

  void run() {
    std::unique_lock lock(mutex);
    for (;;) {
      ready.wait(lock, [&] { return stopping || !jobs.empty(); });
      if (stopping)
        return;
      auto job = std::move(jobs.front());
      jobs.pop_front();
      lock.unlock();
      Frame output;
      if (!job.peer.expired()) {
        try {
          output = execute(job);
        } catch (...) {
          // Unknown completion is not a definite rejection. Close that peer.
        }
      }
      lock.lock();
      bytes -= job.bytes;
      if (output && responseBytes + output->size() > maxFrame * 2)
        output.reset();
      if (output)
        responseBytes += output->size();
      results.push_back({job.peer, std::move(output)});
    }
  }

  void drain() {
    std::deque<Completion> completed;
    {
      std::lock_guard lock(mutex);
      results.swap(completed);
      outstanding -= completed.size();
      responseBytes = 0;
    }
    for (auto &item : completed)
      if (auto peer = item.peer.lock())
        peer->push(std::move(item.frame));
  }
};

struct Server {
  std::string secret{randomToken<32>()};
  Handle listener;
  std::deque<std::shared_ptr<Peer>> peers;
  Worker worker;
  bool handled{};
  bool retiring{};

  void receiveRequest(const std::shared_ptr<Peer> &peer, const std::string &packet) {
    auto data = decode(packet);
    if (!peer->challenge.empty()) {
      const auto nonce = data.at("nonce").get<std::string>();
      const auto mask = unsignedField(data, "subscriptions");
      const auto client = data.at("proof").get<std::string>();
      const auto prefix = "stream3:" + std::to_string(protocol) + ":";
      const auto suffix = ":" + endpoint + ":" + peer->challenge + ":" + nonce + ":" + std::to_string(mask);
      if (!isHex(nonce, 64) || !matches(client, proof(secret, prefix + "client" + suffix))) {
        peer->closed = true;
        return;
      }
      peer->push(encode({{"protocol", protocol}, {"proof", proof(secret, prefix + "server" + suffix)}}));
      peer->challenge.clear();
      peer->mask = mask;
      return;
    }
    const auto id = unsignedField(data, "id");
    if (id <= peer->lastId)
      throw std::runtime_error("Engine request out of order");
    peer->lastId = id;
    if (data.contains("subscriptions")) {
      peer->mask = unsignedField(data, "subscriptions");
      peer->push(encode({{"id", id}, {"result", Json::object()}}));
      return;
    }
    auto method = data.at("method").get<std::string>();
    auto &params = data.at("data");
    if (!params.is_object() || method.empty() || method.size() > 128)
      throw std::runtime_error("Invalid engine request");
    const bool async = method == "GetProgramFrame" || method.starts_with("imageStore");
    Job job{peer, id, std::move(method), std::move(params), packet.size()};
    if (async) {
      if (!worker.submit(job))
        peer->push(rejection(id, 503, "Engine image queue is busy."));
    } else {
      peer->push(execute(job, &retiring));
    }
  }

  void broadcast() {
    std::deque<Event> events;
    bool overflow;
    {
      std::lock_guard lock(inbox.mutex);
      events.swap(inbox.events);
      overflow = std::exchange(inbox.overflow, false);
    }
    if (overflow) {
      // Fail closed so subscribers reconcile instead of seeing a false history.
      for (auto &peer : peers)
        if (peer->mask)
          peer->closed = true;
      return;
    }
    for (auto &event : events) {
      const auto category = eventMask(event.name);
      Frame frame;
      for (auto &peer : peers) {
        if (!(peer->mask & category) || peer->closed)
          continue;
        try {
          if (!frame)
            frame = encode({{"event", event.name}, {"data", std::move(event.data)}});
          peer->push(frame);
        } catch (...) {
          peer->closed = true;
        }
      }
    }
  }

  void poll() {
    handled = false;
    if (retiring)
      return;
    for (int i = 0; i < 4 && peers.size() < maxPeers; ++i) {
      auto connection = acceptLocal(listener, endpoint);
      if (!connection)
        break;
      handled = true;
      peers.push_back(std::make_shared<Peer>(std::move(connection)));
    }
    worker.drain();
    broadcast();
    // Bounded per-client work and rotating first service protect output ticks.
    const auto until = Clock::now() + 4ms;
    for (size_t index = peers.size(); index && !retiring; --index) {
      auto peer = std::move(peers.front());
      peers.pop_front();
      if (peer->closed || peer->expired())
        continue;
      try {
        size_t budget = transferBudget;
        for (int i = 0; i < 8 && !peer->closed && !retiring; ++i) {
          auto packet = peer->readFrame(budget);
          if (!packet)
            break;
          receiveRequest(peer, *packet);
          if (Clock::now() >= until)
            break;
        }
        // Partial packets also consume this peer's per-turn budget.
        handled |= budget != transferBudget;
        peer->flush();
      } catch (...) {
        peer->closed = true;
      }
      if (!peer->closed)
        peers.push_back(std::move(peer));
      if (Clock::now() >= until)
        break;
    }
  }
};
std::unique_ptr<Server> server;
} // namespace ipc

void lockOwner() {
  using namespace ipc;
  if (guard)
    throw std::runtime_error("Engine profile already open");
  auto acquired = acquire();
  endpoint = randomToken<16>();
  std::filesystem::remove(root() / "control.json");
  publish("engine.lock", std::to_string(processId()) + "\n" + endpoint);
  guard = std::move(acquired);
}
void startIpc() {
  using namespace ipc;
  if (!guard || server)
    throw std::runtime_error("Invalid engine startup order");
  auto next = std::make_unique<Server>();
  next->listener = listenLocal(endpoint);
  try {
    publish("control.json",
            Json{{"protocol", protocol}, {"pid", processId()}, {"id", endpoint}, {"password", next->secret}}
                .dump());
  } catch (...) {
    clearSocket(endpoint);
    throw;
  }
  server = std::move(next);
  std::lock_guard lock(inbox.mutex);
  inbox.running = true;
}

void pollIpc() {
  if (ipc::server)
    ipc::server->poll();
}

void waitForIpc() {
#ifndef _WIN32
  // Wake on a command. Keep Cocoa, CEF and output maintenance within
  // 8 ms even when no client is sending anything.
  const auto &server = ipc::server;
  if (server && !server->handled && !server->retiring && !server->worker.outstanding) {
    std::array<pollfd, ipc::maxPeers + 1> descriptors;
    nfds_t count = 0;
    if (server->peers.size() < ipc::maxPeers)
      descriptors[count++] = {server->listener.fd, POLLIN, 0};
    for (const auto &peer : server->peers) {
      if (!peer->output.empty()) {
        os_sleep_ms(4);
        return;
      }
      descriptors[count++] = {peer->stream.fd, POLLIN, 0};
    }
    if (::poll(descriptors.data(), count, 8) >= 0)
      return;
  }
#endif
  // Preserve the busy-loop rate limit and prompt delivery of image replies.
  os_sleep_ms(4);
}

bool subscribed(std::string_view event) {
  if (!ipc::server)
    return false;
  const auto mask = ipc::eventMask(event);
  return std::any_of(ipc::server->peers.begin(), ipc::server->peers.end(),
                     [mask](const auto &peer) { return !peer->closed && (peer->mask & mask); });
}

void stopIpc() {
  using namespace ipc;
  if (!server)
    return;
  {
    std::lock_guard lock(inbox.mutex);
    inbox.running = false;
    inbox.events.clear();
    inbox.overflow = false;
  }
  std::error_code ignored;
  std::filesystem::remove(root() / "control.json", ignored);
  server->listener = Handle();
  clearSocket(endpoint);
  // Flush the retirement acknowledgement without waiting on a blocked reader.
  for (auto &peer : server->peers)
    peer->flush();
  server->peers.clear();
  server.reset(); // Joins bounded in-flight capture before libobs teardown.
}

void unlockOwner() {
  using namespace ipc;
  if (!guard)
    return;
  stopIpc();
  std::error_code ignored;
  std::filesystem::remove(root() / "engine.lock", ignored);
  guard = Handle();
}

void emit(std::string event, Json data) {
  using namespace ipc;
  std::lock_guard lock(inbox.mutex);
  if (!inbox.running || inbox.overflow)
    return;
  if (event == "InputVolumeMeters" && inbox.events.size() >= 128)
    return;
  if (inbox.events.size() >= 256) {
    inbox.overflow = true;
    return;
  }
  inbox.events.push_back({std::move(event), std::move(data)});
}
} // namespace stream3::engine
