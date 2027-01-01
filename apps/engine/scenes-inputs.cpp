// SPDX-License-Identifier: GPL-2.0-or-later
#include "scenes.hpp"
#include <array>

namespace stream3::engine::scenes {
const std::vector<std::string> inputMethods{"GetInputList",
                                            "GetInputKindList",
                                            "GetSpecialInputs",
                                            "GetInputSettings",
                                            "GetInputDefaultSettings",
                                            "SetInputSettings",
                                            "SetInputName",
                                            "CreateInput",
                                            "RemoveInput",
                                            "GetSourceActive",
                                            "GetInputMute",
                                            "SetInputMute",
                                            "GetInputVolume",
                                            "GetInputVolumeMeters",
                                            "SetInputVolume",
                                            "GetInputAudioBalance",
                                            "SetInputAudioBalance",
                                            "GetInputAudioSyncOffset",
                                            "SetInputAudioSyncOffset",
                                            "GetInputAudioMonitorType",
                                            "SetInputAudioMonitorType",
                                            "GetInputAudioTracks",
                                            "SetInputAudioTracks",
                                            "GetSourceFilterList",
                                            "GetSourceFilterKindList",
                                            "GetSourceFilterDefaultSettings",
                                            "CreateSourceFilter",
                                            "RemoveSourceFilter",
                                            "GetSourceFilter",
                                            "SetSourceFilterEnabled",
                                            "SetSourceFilterSettings",
                                            "SetSourceFilterIndex",
                                            "GetMediaInputStatus",
                                            "SetMediaInputCursor",
                                            "OffsetMediaInputCursor",
                                            "TriggerMediaInputAction"};

namespace {
std::vector<std::string> kinds(bool filters, bool unversioned = false) {
  const char *id = nullptr, *base = nullptr;
  std::vector<std::string> result;
  for (size_t i = 0; filters ? obs_enum_filter_types(i, &id) : obs_enum_input_types2(i, &id, &base); ++i) {
    if (obs_get_source_output_flags(id) & (OBS_SOURCE_DEPRECATED | OBS_SOURCE_CAP_DISABLED))
      continue;
    const char *name = unversioned && base ? base : id;
    if (!contains(result, name))
      result.emplace_back(name);
  }
  return result;
}

std::string kind(const Json &data, bool filter) {
  auto id = text(data, filter ? "filterKind" : "inputKind");
  if (!contains(kinds(filter), id))
    fail(600, "This source type is unavailable.");
  return id;
}

Json defaults(const std::string &id) {
  OBSDataAutoRelease config = obs_get_source_defaults(id.c_str());
  return toJson(config, true);
}

Json configuration(obs_source_t *source) {
  OBSDataAutoRelease config = obs_source_get_settings(source);
  return toJson(config);
}

Json exposedInputSettings(Json result, bool event = false) {
  // Portal grants are private to the saved graph. Live needs browser URLs
  // to identify managed overlays, but event consumers never do.
  result.erase("RestoreToken");
  if (event)
    result.erase("url");
  return result;
}

void apply(obs_source_t *source, const Json &data, const char *key) {
  auto patch = settings(object(data, key));
  if (!data.contains("overlay") || flag(data, "overlay"))
    obs_source_update(source, patch);
  else
    obs_source_reset_settings(source, patch);
  dirty();
}

Json inputRow(obs_source_t *source) {
  auto row = identity(source, "input");
  row["inputKind"] = obs_source_get_id(source);
  row["unversionedInputKind"] = obs_source_get_unversioned_id(source);
  row["inputKindCaps"] = obs_source_get_output_flags(source);
  return row;
}

Json createInput(const Json &data) {
  auto *scene = sceneFor(data);
  auto name = text(data, "inputName");
  checkName(name);
  auto id = kind(data, false);
  const bool enabled = !data.contains("sceneItemEnabled") || flag(data, "sceneItemEnabled");
  const auto count = std::count_if(sources().begin(), sources().end(), input);
  if (static_cast<size_t>(count) >= maxInputs)
    fail(604, "Too many inputs.");
  if (items(scene).size() >= maxItems)
    fail(604, "Too many scene items.");
  auto config = settings(data.contains("inputSettings") ? data.at("inputSettings") : Json::object());
  OBSSourceAutoRelease source = obs_source_create(id.c_str(), name.c_str(), config, nullptr);
  if (!source || obs_obj_invalid(source))
    fail(701, "Could not create the input.");
  auto event = inputRow(source);
  event["inputSettings"] = exposedInputSettings(configuration(source), true);
  event["defaultInputSettings"] = exposedInputSettings(defaults(id), true);
  addSource(source);
  int64_t item;
  try {
    item = place(scene, source, enabled);
  } catch (...) {
    removeSource(source);
    throw;
  }
  emit("InputCreated", std::move(event));
  return {{"inputUuid", obs_source_get_uuid(source)}, {"sceneItemId", item}};
}

// The libobs filter enumeration follows processing order. Its backing array
// is reversed. Only the mutating call below takes a backing array index.
Json filtersFor(obs_source_t *source) {
  if (obs_source_filter_count(source) > maxFilters)
    fail(604, "Too many filters.");
  std::vector<OBSSource> filters;
  filters.reserve(maxFilters);
  obs_source_enum_filters(
      source,
      [](obs_source_t *, obs_source_t *filter, void *opaque) {
        static_cast<std::vector<OBSSource> *>(opaque)->emplace_back(filter);
      },
      &filters);
  auto list = Json::array();
  for (const auto &filter : filters)
    list.push_back({{"filterName", obs_source_get_name(filter)},
                    {"filterKind", obs_source_get_id(filter)},
                    {"filterIndex", list.size()},
                    {"filterEnabled", obs_source_enabled(filter)},
                    {"filterSettings", configuration(filter)}});
  return list;
}

Json filterRequest(const std::string &method, const Json &data) {
  if (method == "GetSourceFilterKindList")
    return {{"sourceFilterKinds", kinds(true)}};
  if (method == "GetSourceFilterDefaultSettings")
    return {{"defaultFilterSettings", defaults(kind(data, true))}};
  auto *source = lookup(data, "source");
  if (method == "GetSourceFilterList")
    return {{"filters", filtersFor(source)}};
  auto name = text(data, "filterName");
  OBSSourceAutoRelease filter = obs_source_get_filter_by_name(source, name.c_str());
  auto event = identity(source, "source");
  const auto count = obs_source_filter_count(source);
  if (method == "CreateSourceFilter") {
    if (filter)
      fail(601, "Filter name already in use.");
    if (count >= maxFilters)
      fail(604, "Too many filters.");
    auto id = kind(data, true);
    auto config = settings(data.contains("filterSettings") ? data.at("filterSettings") : Json::object());
    OBSSourceAutoRelease created = obs_source_create_private(id.c_str(), name.c_str(), config);
    if (!created || obs_obj_invalid(created))
      fail(701, "Could not create this filter.");
    obs_source_filter_add(source, created);
    if (obs_source_filter_get_index(source, created) < 0)
      fail(701, "Could not attach this filter.");
    event["filterKind"] = id;
    event["filterName"] = name;
    event["filterIndex"] = count;
    event["filterSettings"] = configuration(created);
    event["defaultFilterSettings"] = defaults(id);
    emit("SourceFilterCreated", std::move(event));
    dirty();
    return Json::object();
  }
  if (!filter || !count)
    fail(600, "Filter no longer exists.");
  if (method == "GetSourceFilter") {
    const auto list = filtersFor(source);
    for (const auto &row : list)
      if (row.at("filterName") == name)
        return row;
    fail(600, "Filter no longer exists.");
  }
  if (method == "SetSourceFilterIndex") {
    auto index = integer(data, "filterIndex", 0, count - 1);
    obs_source_filter_set_index(source, filter, count - 1 - static_cast<size_t>(index));
    event["filters"] = filtersFor(source);
    emit("SourceFilterListReindexed", std::move(event));
  } else {
    event["filterName"] = name;
    if (method == "RemoveSourceFilter") {
      obs_source_filter_remove(source, filter);
      emit("SourceFilterRemoved", std::move(event));
    } else if (method == "SetSourceFilterEnabled") {
      const auto enabled = flag(data, "filterEnabled");
      if (obs_source_enabled(filter) == enabled)
        return Json::object();
      obs_source_set_enabled(filter, enabled);
      event["filterEnabled"] = obs_source_enabled(filter);
      emit("SourceFilterEnableStateChanged", std::move(event));
    } else if (method == "SetSourceFilterSettings") {
      apply(filter, data, "filterSettings");
      event["filterSettings"] = configuration(filter);
      emit("SourceFilterSettingsChanged", std::move(event));
    } else {
      fail(204, "Unknown filter command.");
    }
  }
  dirty();
  return Json::object();
}

Json mediaRequest(obs_source_t *source, const std::string &method, const Json &data) {
  if (!(obs_source_get_output_flags(source) & OBS_SOURCE_CONTROLLABLE_MEDIA))
    fail(604, "This input has no media controls.");
  if (method == "GetMediaInputStatus") {
    constexpr std::array states{"OBS_MEDIA_STATE_NONE",    "OBS_MEDIA_STATE_PLAYING",
                                "OBS_MEDIA_STATE_OPENING", "OBS_MEDIA_STATE_BUFFERING",
                                "OBS_MEDIA_STATE_PAUSED",  "OBS_MEDIA_STATE_STOPPED",
                                "OBS_MEDIA_STATE_ENDED",   "OBS_MEDIA_STATE_ERROR"};
    return {{"mediaState", states.at(obs_source_media_get_state(source))},
            {"mediaDuration", obs_source_media_get_duration(source)},
            {"mediaCursor", obs_source_media_get_time(source)}};
  }
  if (method == "TriggerMediaInputAction") {
    auto action = text(data, "mediaAction");
    if (action == "play" || action == "pause")
      obs_source_media_play_pause(source, action == "pause");
    else if (action == "stop")
      obs_source_media_stop(source);
    else if (action == "restart")
      obs_source_media_restart(source);
    else
      fail(400, "Unknown media action.");
    auto event = identity(source, "input");
    event["mediaAction"] = action;
    emit("MediaInputActionTriggered", std::move(event));
  } else {
    constexpr int64_t limit = 9007199254740991LL;
    auto cursor = method == "SetMediaInputCursor"
                      ? integer(data, "mediaCursor", 0, limit)
                      : std::clamp<int64_t>(obs_source_media_get_time(source), 0, limit) +
                            integer(data, "mediaCursorOffset", -limit, limit);
    auto duration = obs_source_media_get_duration(source);
    if (duration <= 0)
      fail(604, "This input has no seekable media.");
    obs_source_media_set_time(source, std::clamp<int64_t>(cursor, 0, duration));
  }
  return Json::object();
}

// libobs controls monitoring independently from routing. For monitor-only
// mode silence the real mixers and store the chosen tracks alongside this
// source. Editing the selection must never leak monitor audio to a stream.
constexpr auto savedMixers = "stream3MonitorTracks";
constexpr auto silent = "OBS_MONITORING_TYPE_NONE";
constexpr auto monitorOnly = "OBS_MONITORING_TYPE_MONITOR_ONLY";
constexpr auto monitorOutput = "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT";

uint32_t tracksOf(obs_source_t *source, obs_data_t *privateData) {
  return obs_data_has_user_value(privateData, savedMixers)
             ? static_cast<uint32_t>(obs_data_get_int(privateData, savedMixers))
             : obs_source_get_audio_mixers(source);
}

Json tracks(obs_source_t *source) {
  OBSDataAutoRelease privateData = obs_source_get_private_settings(source);
  auto mask = tracksOf(source, privateData);
  Json result = Json::object();
  for (unsigned i = 0; i < MAX_AUDIO_MIXES; ++i)
    result[std::to_string(i + 1)] = (mask & (1u << i)) != 0;
  return result;
}

void setTracks(obs_source_t *source, const Json &patch) {
  OBSDataAutoRelease privateData = obs_source_get_private_settings(source);
  auto mask = tracksOf(source, privateData);
  for (const auto &[key, value] : patch.items()) {
    if (key.size() != 1 || key[0] < '1' || key[0] >= '1' + MAX_AUDIO_MIXES || !value.is_boolean())
      fail(400, "Invalid audio track selection.");
    auto bit = 1u << (key[0] - '1');
    mask = value.get<bool>() ? mask | bit : mask & ~bit;
  }
  if (obs_data_has_user_value(privateData, savedMixers))
    obs_data_set_int(privateData, savedMixers, mask);
  else
    obs_source_set_audio_mixers(source, mask);
}

const char *monitor(obs_source_t *source) {
  if (!obs_source_get_monitoring_enabled(source))
    return silent;
  OBSDataAutoRelease privateData = obs_source_get_private_settings(source);
  return obs_data_has_user_value(privateData, savedMixers) ? monitorOnly : monitorOutput;
}

void setMonitor(obs_source_t *source, const std::string &mode) {
  if (mode != silent && mode != monitorOnly && mode != monitorOutput)
    fail(400, "Unknown monitoring mode.");
  if (mode != silent && !obs_audio_monitoring_available())
    fail(604, "Audio monitoring unavailable.");
  OBSDataAutoRelease privateData = obs_source_get_private_settings(source);
  auto mask = tracksOf(source, privateData);
  if (mode == monitorOnly) {
    obs_data_set_int(privateData, savedMixers, mask);
    obs_source_set_audio_mixers(source, 0);
  }
  obs_source_set_monitoring_enabled(source, mode != silent);
  if (mode != monitorOnly && obs_data_has_user_value(privateData, savedMixers)) {
    obs_source_set_audio_mixers(source, mask);
    obs_data_erase(privateData, savedMixers);
  }
}

Json volume(obs_source_t *source) {
  auto mul = obs_source_get_volume(source);
  auto db = mul > 0 ? std::clamp(20.0 * std::log10(static_cast<double>(mul)), -100.0, 26.0) : -100.0;
  return {{"inputVolumeMul", mul}, {"inputVolumeDb", db}};
}

Json mixer(obs_source_t *source, const std::string &method, const Json &data) {
  if (!audio(source))
    fail(604, "The specified input does not support audio.");
  constexpr int64_t nsPerMs = 1000000;
  if (method == "GetInputMute")
    return {{"inputMuted", obs_source_muted(source)}};
  if (method == "GetInputVolume")
    return volume(source);
  if (method == "GetInputAudioBalance")
    return {{"inputAudioBalance", obs_source_get_balance_value(source)}};
  if (method == "GetInputAudioSyncOffset")
    return {{"inputAudioSyncOffset", obs_source_get_sync_offset(source) / nsPerMs}};
  if (method == "GetInputAudioTracks")
    return {{"inputAudioTracks", tracks(source)}};
  if (method == "GetInputAudioMonitorType")
    return {{"monitorType", monitor(source)}};
  auto event = identity(source, "input");
  if (method == "SetInputMute") {
    auto muted = flag(data, "inputMuted");
    if (muted == obs_source_muted(source))
      return Json::object();
    obs_source_set_muted(source, muted);
    event["inputMuted"] = obs_source_muted(source);
    emit("InputMuteStateChanged", std::move(event));
  } else if (method == "SetInputVolume") {
    if (data.contains("inputVolumeMul") == data.contains("inputVolumeDb"))
      fail(400, "Specify a single volume.");
    auto mul = static_cast<float>(data.contains("inputVolumeMul")
                                      ? number(data, "inputVolumeMul", 0, 20)
                                      : std::pow(10.0, number(data, "inputVolumeDb", -100, 26) / 20.0));
    if (mul == obs_source_get_volume(source))
      return Json::object();
    obs_source_set_volume(source, mul);
    event.update(volume(source));
    emit("InputVolumeChanged", std::move(event));
  } else if (method == "SetInputAudioBalance") {
    auto balance = static_cast<float>(number(data, "inputAudioBalance", 0, 1));
    if (balance == obs_source_get_balance_value(source))
      return Json::object();
    obs_source_set_balance_value(source, balance);
    event["inputAudioBalance"] = obs_source_get_balance_value(source);
    emit("InputAudioBalanceChanged", std::move(event));
  } else if (method == "SetInputAudioSyncOffset") {
    auto offset = integer(data, "inputAudioSyncOffset", -950, 20000) * nsPerMs;
    if (offset == obs_source_get_sync_offset(source))
      return Json::object();
    obs_source_set_sync_offset(source, offset);
    event["inputAudioSyncOffset"] = obs_source_get_sync_offset(source) / nsPerMs;
    emit("InputAudioSyncOffsetChanged", std::move(event));
  } else if (method == "SetInputAudioMonitorType") {
    auto mode = text(data, "monitorType");
    if (mode == monitor(source))
      return Json::object();
    setMonitor(source, mode);
    event["monitorType"] = monitor(source);
    emit("InputAudioMonitorTypeChanged", std::move(event));
  } else if (method == "SetInputAudioTracks") {
    auto before = tracks(source);
    setTracks(source, object(data, "inputAudioTracks"));
    event["inputAudioTracks"] = tracks(source);
    if (event["inputAudioTracks"] == before)
      return Json::object();
    emit("InputAudioTracksChanged", std::move(event));
  } else {
    fail(204, "Unknown mixer command.");
  }
  dirty();
  return Json::object();
}
} // namespace

Json inputRequest(const std::string &method, const Json &data) {
  if (method == "GetInputKindList")
    return {{"inputKinds", kinds(false, data.contains("unversioned") && flag(data, "unversioned"))}};
  if (method == "GetInputDefaultSettings")
    return {{"defaultInputSettings", exposedInputSettings(defaults(kind(data, false)))}};
  if (method == "GetSpecialInputs")
    return Json::object();
  if (method == "GetInputVolumeMeters")
    return inputMeters();
  if (method == "GetInputList") {
    auto filter = data.contains("inputKind") ? text(data, "inputKind") : std::string();
    auto list = Json::array();
    for (const auto &source : sources())
      if (input(source) && (filter.empty() || filter == obs_source_get_id(source)))
        list.push_back(inputRow(source));
    return {{"inputs", std::move(list)}};
  }
  if (method == "GetSourceActive") {
    auto *source = lookup(data, "source");
    return {{"videoActive", obs_source_active(source)}, {"videoShowing", obs_source_showing(source)}};
  }
  if (method.find("SourceFilter") != std::string::npos)
    return filterRequest(method, data);
  if (method == "CreateInput")
    return createInput(data);
  auto *source = lookup(data, "input");
  if (!input(source))
    fail(602, "Choose an input.");
  if (method == "GetInputSettings")
    return {{"inputKind", obs_source_get_id(source)},
            {"inputSettings", exposedInputSettings(configuration(source))}};
  if (method == "SetInputSettings") {
    apply(source, data, "inputSettings");
    auto event = identity(source, "input");
    event["inputSettings"] = exposedInputSettings(configuration(source), true);
    emit("InputSettingsChanged", std::move(event));
  } else if (method == "SetInputName") {
    auto name = text(data, "newInputName");
    checkName(name, source);
    auto old = std::string(obs_source_get_name(source));
    if (name == old)
      return Json::object();
    obs_source_set_name(source, name.c_str());
    auto event = identity(source, "input");
    event["oldInputName"] = std::move(old);
    emit("InputNameChanged", std::move(event));
  } else if (method == "RemoveInput") {
    auto event = identity(source, "input");
    unplaceAll(source);
    removeSource(source);
    emit("InputRemoved", std::move(event));
  } else if (method.find("MediaInput") != std::string::npos) {
    return mediaRequest(source, method, data);
  } else {
    return mixer(source, method, data);
  }
  dirty();
  return Json::object();
}
} // namespace stream3::engine::scenes
