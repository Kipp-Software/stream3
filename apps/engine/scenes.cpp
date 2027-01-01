// SPDX-License-Identifier: GPL-2.0-or-later
#include "scenes.hpp"
#ifdef __APPLE__
#include "capture-access.hpp"
#include "window-restore.hpp"
#endif
#include <util/platform.h>
#include <array>
#include <fstream>
#include <set>

namespace stream3::engine {
namespace scenes {
namespace {
const std::vector<std::string> methods{"GetSceneCollectionList",
                                       "GetPersistentData",
                                       "SetPersistentData",
                                       "GetSceneList",
                                       "GetGroupList",
                                       "CreateScene",
                                       "RemoveScene",
                                       "SetSceneName",
                                       "GetCurrentProgramScene",
                                       "SetCurrentProgramScene",
                                       "GetCurrentPreviewScene",
                                       "SetCurrentPreviewScene",
                                       "GetStudioModeEnabled",
                                       "SetStudioModeEnabled",
                                       "GetSceneTransitionList",
                                       "GetCurrentSceneTransition",
                                       "SetCurrentSceneTransition",
                                       "SetCurrentSceneTransitionDuration",
                                       "GetCurrentSceneTransitionCursor"};

// Hold strong references to exactly the public sources in the collection.
// Private encoders, filters, transitions and portrait sources never enter the inventory.
struct Collection {
  std::vector<OBSSource> sources;
  std::array<OBSSource, 2> transitions;
  obs_source_t *program = nullptr;
  obs_source_t *preview = nullptr;
  obs_source_t *transition = nullptr;
  uint32_t duration = 300;
  bool studio = false;
  bool ready = false;
  bool recovering = false;
  Json slots = Json::object();
} state;

// obs_save_source raises the same signal as an asynchronous plugin save.
// Ignore our own synchronous notification without dropping a concurrent one.
thread_local bool snapshotting = false;

constexpr size_t maxBytes = 32 * 1024 * 1024;

Json sceneList() {
  Json result = Json::array();
  for (auto &source : state.sources) {
    if (!obs_scene_from_source(source))
      continue;
    auto row = identity(source, "scene");
    row["sceneIndex"] = result.size();
    result.push_back(std::move(row));
  }
  return result;
}

obs_source_t *createScene(const std::string &name) {
  if (sceneList().size() >= maxScenes)
    fail(604, "Too many scenes.");
  checkName(name);
  OBSSceneAutoRelease scene = obs_scene_create(name.c_str());
  if (!scene)
    fail(701, "Could not create the scene.");
  auto *source = obs_scene_get_source(scene);
  addSource(source);
  return source;
}

void selectTransition(obs_source_t *next) {
  if (state.transition == next)
    return;
  if (state.transition) {
    if (obs_transition_is_active(state.transition))
      fail(604, "Wait for the current transition.");
    obs_transition_swap_begin(next, state.transition);
    obs_set_output_source(0, next);
    obs_transition_swap_end(next, state.transition);
  } else {
    obs_transition_set(next, state.program);
    obs_set_output_source(0, next);
  }
  state.transition = next;
}

Json transitionInfo(obs_source_t *source) {
  auto row = identity(source, "transition");
  row["transitionKind"] = obs_source_get_id(source);
  row["transitionFixed"] = obs_transition_fixed(source);
  row["transitionConfigurable"] = false;
  return row;
}

void selectPreview(obs_source_t *next) {
  if (state.preview == next)
    return;
  state.preview = next;
  emit("CurrentPreviewSceneChanged", identity(next, "scene"));
}

Json switching(const std::string &method, const Json &data) {
  if (method == "GetStudioModeEnabled")
    return {{"studioModeEnabled", state.studio}};
  if (method == "SetStudioModeEnabled") {
    bool studio = flag(data, "studioModeEnabled");
    if (studio != state.studio) {
      state.studio = studio;
      state.preview = studio ? state.program : nullptr;
      emit("StudioModeStateChanged", {{"studioModeEnabled", studio}});
      if (studio)
        emit("CurrentPreviewSceneChanged", identity(state.preview, "scene"));
    }
  } else if (method == "GetCurrentProgramScene" || method == "GetCurrentPreviewScene") {
    bool preview = method == "GetCurrentPreviewScene";
    auto *source = preview ? state.preview : state.program;
    if (!source)
      fail(501, "Enable Studio Mode before using preview.");
    return identity(source, "scene");
  } else if (method == "SetCurrentProgramScene") {
    auto *next = obs_scene_get_source(sceneFor(data));
    if (state.program != next) {
      if (!obs_transition_start(state.transition, OBS_TRANSITION_MODE_AUTO, state.duration, next))
        fail(703, "Could not switch the program scene.");
      auto *previous = state.program;
      state.program = next;
      emit("CurrentProgramSceneChanged", identity(next, "scene"));
      if (state.studio && state.preview == next)
        selectPreview(previous);
    }
  } else if (method == "SetCurrentPreviewScene") {
    if (!state.studio)
      fail(501, "Enable Studio Mode before using preview.");
    selectPreview(obs_scene_get_source(sceneFor(data)));
  } else if (method == "GetSceneTransitionList") {
    auto row = identity(state.transition, "currentSceneTransition");
    row["currentSceneTransitionKind"] = obs_source_get_id(state.transition);
    row["transitions"] = Json::array();
    for (const auto &transition : state.transitions)
      row["transitions"].push_back(transitionInfo(transition));
    return row;
  } else if (method == "GetCurrentSceneTransition") {
    auto row = transitionInfo(state.transition);
    row["transitionDuration"] = obs_transition_fixed(state.transition) ? Json(nullptr) : Json(state.duration);
    row["transitionSettings"] = nullptr;
    return row;
  } else if (method == "GetCurrentSceneTransitionCursor") {
    return {{"transitionCursor", obs_transition_get_time(state.transition)}};
  } else if (method == "SetCurrentSceneTransition") {
    auto key = data.contains("transitionUuid") ? "transitionUuid" : "transitionName";
    auto target = text(data, key);
    for (auto &transition : state.transitions) {
      auto row = identity(transition, "transition");
      if (row.at(key) != target)
        continue;
      if (state.transition != transition.Get()) {
        selectTransition(transition);
        dirty();
        emit("CurrentSceneTransitionChanged", std::move(row));
      }
      return Json::object();
    }
    fail(600, "Transition not found.");
  } else if (method == "SetCurrentSceneTransitionDuration") {
    if (obs_transition_fixed(state.transition))
      fail(604, "This transition has a fixed duration.");
    state.duration = static_cast<uint32_t>(integer(data, "transitionDuration", 50, 20000));
    emit("CurrentSceneTransitionDurationChanged", {{"transitionDuration", state.duration}});
  } else {
    fail(204, "Unknown scene command.");
  }
  dirty();
  return Json::object();
}

// Keep the saved graph together with its selected program, preview and
// segment receipts. libobs handles native scene references, filters and
// plugin state. Never use a saved canvas ID to select an output graph.
Json readGraph(const std::filesystem::path &path) {
  if (!std::filesystem::is_regular_file(std::filesystem::symlink_status(path)) ||
      std::filesystem::file_size(path) > maxBytes)
    fail(703, "Invalid production scene file.");
  std::ifstream file(path, std::ios::binary);
  if (!file)
    fail(703, "Cannot read production scenes.");
  Json graph = Json::parse(file, [](int depth, Json::parse_event_t, Json &) {
    if (depth > 128)
      fail(703, "Production scene nesting is too deep.");
    return true;
  });
  if (graph.at("version") != 1 || !graph.at("sources").is_array() ||
      graph.at("sources").size() > maxScenes + maxInputs || !graph.at("slots").is_object())
    fail(703, "Unsupported production scene collection.");
  std::set<std::string> ids, names;
  std::set<std::string> scenes;
  for (auto &entry : graph.at("sources")) {
    auto uuid = text(entry, "uuid", 36);
    if (uuid.size() != 36 || !ids.insert(uuid).second || !names.insert(text(entry, "name")).second)
      fail(703, "Duplicate or invalid identity in production scenes.");
    if (text(entry, "id") == "scene")
      scenes.insert(uuid);
    const auto &config = object(entry, "settings");
    if ((config.contains("items") && config.at("items").size() > maxItems) ||
        (entry.contains("filters") && entry.at("filters").size() > maxFilters))
      fail(703, "The production scene exceeds its item limit.");
    entry.erase("canvas_uuid");
  }
  if (scenes.size() > maxScenes || ids.size() - scenes.size() > maxInputs ||
      !scenes.contains(text(graph, "program")) ||
      (flag(graph, "studio") && !scenes.contains(text(graph, "preview"))))
    fail(703, "Invalid program or preview scene.");
  integer(graph, "duration", 50, 20000);
  text(graph, "transition");
  return graph;
}

void loadGraph() {
  const auto file = root() / "scenes.json";
  const auto backup = root() / "scenes.json.bak";
  if (!std::filesystem::exists(file) && !std::filesystem::exists(backup)) {
    state.program = createScene("Scene");
    return;
  }
  Json graph;
  try {
    graph = readGraph(file);
  } catch (const std::exception &) {
    // Keep the known good backup intact until a complete save succeeds.
    graph = readGraph(backup);
    state.recovering = true;
  }
  state.studio = flag(graph, "studio");
  state.duration = static_cast<uint32_t>(integer(graph, "duration", 50, 20000));
  state.slots = std::move(graph.at("slots"));

  OBSDataArrayAutoRelease array = obs_data_array_create();
  for (auto &entry : graph.at("sources")) {
#ifdef __APPLE__
    bindWindow(entry, true, capture_window_owner);
#endif
    auto record = settings(entry);
    obs_data_array_push_back(array, record);
  }
  state.sources.reserve(graph.at("sources").size());
  obs_load_sources(array, [](void *, obs_source_t *source) { state.sources.emplace_back(source); }, nullptr);
  if (state.sources.size() != graph.at("sources").size())
    fail(703, "Could not load every production source.");
  for (const auto &source : state.sources) {
    if (obs_obj_is_private(source) || (!input(source) && !obs_group_or_scene_from_source(source)))
      fail(703, "Unexpected source in production scenes.");
    if (input(source))
      watchInput(source);
  }
  state.program = lookup({{"sceneUuid", graph.at("program")}}, "scene");
  if (state.studio)
    state.preview = lookup({{"sceneUuid", graph.at("preview")}}, "scene");
  if (graph.at("transition") == "cut_transition")
    selectTransition(state.transitions[1]);
}

Json collectionRequest(const std::string &method, const Json &data) {
  if (method == "GetSceneCollectionList")
    return {{"currentSceneCollectionName", "Production"}, {"sceneCollections", Json::array({"Production"})}};
  if (method == "GetPersistentData" || method == "SetPersistentData") {
    if (text(data, "realm") != "profile")
      fail(400, "Unknown production settings realm.");
    auto key = text(data, "slotName");
    if (method == "GetPersistentData")
      return {{"slotValue", state.slots.contains(key) ? state.slots.at(key) : Json(nullptr)}};
    if (!data.contains("slotValue") || (!state.slots.contains(key) && state.slots.size() >= 32))
      fail(400, "Invalid production settings slot.");
    auto previous = state.slots;
    if (data.at("slotValue").is_null())
      state.slots.erase(key);
    else
      state.slots[key] = data.at("slotValue");
    try {
      // A segment receipt is durable before any subsequent audio or scene mutation.
      saveScenes();
    } catch (...) {
      state.slots = std::move(previous);
      throw;
    }
    return Json::object();
  }
  if (method == "GetSceneList") {
    auto row = identity(state.program, "currentProgramScene");
    row["currentPreviewSceneName"] = nullptr;
    row["currentPreviewSceneUuid"] = nullptr;
    if (state.studio)
      row.update(identity(state.preview, "currentPreviewScene"));
    row["scenes"] = sceneList();
    return row;
  }
  if (method == "GetGroupList") {
    Json groups = Json::array();
    for (const auto &source : state.sources)
      if (obs_source_is_group(source))
        groups.push_back(obs_source_get_name(source));
    return {{"groups", groups}};
  }
  if (method == "CreateScene") {
    auto *source = createScene(text(data, "sceneName"));
    auto row = identity(source, "scene");
    row["isGroup"] = false;
    emit("SceneCreated", row);
    emit("SceneListChanged", {{"scenes", sceneList()}});
    dirty();
    return {{"sceneUuid", row.at("sceneUuid")}};
  }
  if (method == "RemoveScene" || method == "SetSceneName") {
    auto *scene = sceneFor(data);
    auto *source = obs_scene_get_source(scene);
    if (method == "RemoveScene") {
      if (source == state.program || source == state.preview || obs_source_active(source) ||
          !items(scene).empty() || placed(source))
        fail(604, "Switch away from this scene and remove all placements first.");
      auto row = identity(source, "scene");
      row["isGroup"] = false;
      removeSource(source);
      emit("SceneRemoved", std::move(row));
    } else {
      const auto name = text(data, "newSceneName");
      checkName(name, source);
      auto old = std::string(obs_source_get_name(source));
      if (name == old)
        return Json::object();
      obs_source_set_name(source, name.c_str());
      auto row = identity(source, "scene");
      row["oldSceneName"] = old;
      emit("SceneNameChanged", std::move(row));
    }
    emit("SceneListChanged", {{"scenes", sceneList()}});
    dirty();
    return Json::object();
  }
  return switching(method, data);
}
} // namespace

void sourceSaved() {
  if (!snapshotting)
    dirty();
}

const std::vector<OBSSource> &sources() {
  return state.sources;
}

obs_source_t *lookup(const Json &data, std::string prefix) {
  const std::string uuidKey = prefix + "Uuid", nameKey = prefix + "Name";
  const bool uuid = data.contains(uuidKey);
  const auto target = text(data, (uuid ? uuidKey : nameKey).c_str());
  for (const auto &source : state.sources) {
    if (obs_source_removed(source))
      continue;
    if (target != (uuid ? obs_source_get_uuid(source) : obs_source_get_name(source)))
      continue;
    if (uuid && data.contains(nameKey) && data.at(nameKey) != obs_source_get_name(source))
      fail(600, "The selected source has changed.");
    return source;
  }
  fail(600, "Source not found.");
}

obs_scene_t *sceneFor(const Json &data, bool group) {
  auto *source = lookup(data, "scene");
  auto *scene = group ? obs_group_from_source(source) : obs_scene_from_source(source);
  if (!scene)
    fail(602, "Choose a valid scene or group.");
  return scene;
}

void checkName(const std::string &name, obs_source_t *except) {
  for (const auto &source : state.sources)
    if (source.Get() != except && name == obs_source_get_name(source))
      fail(601, "That name is already in use.");
}

void addSource(obs_source_t *source) {
  state.sources.emplace_back(source);
  if (input(source))
    watchInput(source);
}

void removeSource(obs_source_t *source) {
  if (input(source))
    unwatchInput(source);
  obs_source_remove(source);
  std::erase_if(state.sources, [source](const auto &item) { return item.Get() == source; });
}
} // namespace scenes

void openScenes() try {
  using namespace scenes;
  OBSDataAutoRelease privateData = obs_get_private_data();
  obs_data_set_bool(privateData, "AbsoluteCoordinates", true);
  for (size_t i = 0; i < state.transitions.size(); ++i) {
    OBSSourceAutoRelease transition =
        obs_source_create_private(i ? "cut_transition" : "fade_transition", i ? "Cut" : "Fade", nullptr);
    if (!transition || obs_obj_invalid(transition))
      fail(701, "The transition module is unavailable.");
    state.transitions[i] = transition.Get();
    watchTransition(transition, true);
  }
  loadGraph();
  if (!state.transition)
    selectTransition(state.transitions[0]);
  state.ready = true;
  dirty();
} catch (...) {
  closeScenes();
  throw;
}

void saveScenes() {
  using namespace scenes;
  if (!state.ready)
    return;
  Json graph = {{"version", 1},
                {"program", obs_source_get_uuid(state.program)},
                {"preview", state.preview ? Json(obs_source_get_uuid(state.preview)) : Json(nullptr)},
                {"studio", state.studio},
                {"duration", state.duration},
                {"slots", state.slots},
                {"transition", obs_source_get_id(state.transition)},
                {"sources", Json::array()}};
  for (auto &source : state.sources) {
    snapshotting = true;
    OBSDataAutoRelease record = obs_save_source(source);
    snapshotting = false;
    if (!record)
      fail(702, "Could not save a production source.");
    auto entry = toJson(record);
#ifdef __APPLE__
    bindWindow(entry, false, capture_window_owner);
#endif
    graph["sources"].push_back(std::move(entry));
  }
  const auto json = graph.dump();
  if (json.size() > maxBytes)
    fail(702, "The production scene collection is too large.");
  const auto path = (root() / "scenes.json").u8string();
  if (!os_quick_write_utf8_file_safe(reinterpret_cast<const char *>(path.c_str()), json.data(), json.size(),
                                     false, "tmp", state.recovering ? nullptr : "bak"))
    fail(702, "Could not save production scenes. Check disk space and permissions.");
  state.recovering = false;
}

void closeScenes() {
  using namespace scenes;
  state.ready = false;
  stopEvents();
  for (auto &transition : state.transitions)
    if (transition)
      watchTransition(transition, false);
  obs_set_output_source(0, nullptr);
  for (auto &transition : state.transitions)
    if (transition)
      obs_transition_clear(transition);
  // The main canvas owns an extra reference to each scene. Detach them
  // while the canvas and the source graph are still alive.
  for (auto &source : state.sources)
    if (obs_group_or_scene_from_source(source))
      obs_source_remove(source);
  state = Collection{};
}

void tickScenes() {
  scenes::sendMeters();
}

std::vector<std::string> sceneMethods() {
  auto methods = scenes::methods;
  for (const auto *list : {&scenes::itemMethods, &scenes::inputMethods, &scenes::imageMethods})
    methods.insert(methods.end(), list->begin(), list->end());
  return methods;
}

std::optional<Json> sceneRequest(const std::string &method, const Json &data) {
  using namespace scenes;
  if (contains(methods, method))
    return collectionRequest(method, data);
  if (contains(itemMethods, method))
    return itemRequest(method, data);
  if (contains(inputMethods, method))
    return inputRequest(method, data);
  if (contains(imageMethods, method))
    return imageRequest(method, data);
  if (method == "prepareMediaFrame" || method == "screenCaptureTargets") {
    try {
      if (text(data, "inputUuid", 36).size() != 36)
        fail(400, "Invalid source identifier.");
      auto *source = lookup(data, "input");
      if (!input(source) || obs_obj_invalid(source))
        fail(600, "This source is no longer available.");
      if (method == "prepareMediaFrame")
        return prepareMediaFrame(source);
      return screenCaptureTargets(source);
    } catch (const RequestError &error) {
      return Json{{"success", false}, {"error", error.what()}};
    }
  }
  return std::nullopt;
}
} // namespace stream3::engine
