// SPDX-License-Identifier: GPL-2.0-or-later
#include "scenes.hpp"
#include <array>

namespace stream3::engine::scenes {
const std::vector<std::string> itemMethods{
    "GetSceneItemList",    "GetGroupSceneItemList", "GetSceneItemId",        "GetSceneItemSource",
    "CreateSceneItem",     "RemoveSceneItem",       "GetSceneItemTransform", "SetSceneItemTransform",
    "GetSceneItemEnabled", "SetSceneItemEnabled",   "GetSceneItemLocked",    "SetSceneItemLocked",
    "GetSceneItemIndex",   "SetSceneItemIndex",     "GetSceneItemBlendMode", "SetSceneItemBlendMode"};

namespace {
constexpr std::array boundsTypes{"OBS_BOUNDS_NONE",           "OBS_BOUNDS_STRETCH",
                                 "OBS_BOUNDS_SCALE_INNER",    "OBS_BOUNDS_SCALE_OUTER",
                                 "OBS_BOUNDS_SCALE_TO_WIDTH", "OBS_BOUNDS_SCALE_TO_HEIGHT",
                                 "OBS_BOUNDS_MAX_ONLY"};
constexpr std::array blendModes{"OBS_BLEND_NORMAL", "OBS_BLEND_ADDITIVE", "OBS_BLEND_SUBTRACT",
                                "OBS_BLEND_SCREEN", "OBS_BLEND_MULTIPLY", "OBS_BLEND_LIGHTEN",
                                "OBS_BLEND_DARKEN"};

template <class List> size_t indexOf(const List &options, const std::string &value) {
  auto it = std::find(options.begin(), options.end(), value);
  if (it == options.end())
    fail(400, "Unsupported scene item mode.");
  return static_cast<size_t>(it - options.begin());
}

Json transform(obs_sceneitem_t *item) {
  obs_transform_info info{};
  obs_sceneitem_crop crop{};
  obs_sceneitem_get_info2(item, &info);
  obs_sceneitem_get_crop(item, &crop);
  auto *source = obs_sceneitem_get_source(item);
  auto width = obs_source_get_width(source);
  auto height = obs_source_get_height(source);
  return {{"positionX", info.pos.x},
          {"positionY", info.pos.y},
          {"rotation", info.rot},
          {"scaleX", info.scale.x},
          {"scaleY", info.scale.y},
          {"alignment", info.alignment},
          {"boundsType", boundsTypes.at(info.bounds_type)},
          {"boundsAlignment", info.bounds_alignment},
          {"boundsWidth", info.bounds.x},
          {"boundsHeight", info.bounds.y},
          {"cropToBounds", info.crop_to_bounds},
          {"cropLeft", crop.left},
          {"cropRight", crop.right},
          {"cropTop", crop.top},
          {"cropBottom", crop.bottom},
          {"sourceWidth", width},
          {"sourceHeight", height},
          {"width", width * info.scale.x},
          {"height", height * info.scale.y}};
}

void setTransform(obs_sceneitem_t *item, const Json &patch) {
  obs_transform_info info{};
  obs_sceneitem_crop crop{};
  obs_sceneitem_get_info2(item, &info);
  obs_sceneitem_get_crop(item, &crop);
  auto update = [&patch](const char *key, float &field, double minimum = -1e7) {
    if (patch.contains(key))
      field = static_cast<float>(number(patch, key, minimum, 1e7));
  };
  auto anchor = [&patch](const char *key, uint32_t &value) {
    if (!patch.contains(key))
      return;
    value = static_cast<uint32_t>(integer(patch, key, 0, 10));
    if ((value & 3) == 3)
      fail(400, "Invalid alignment.");
  };
  auto edge = [&patch](const char *key, int &value) {
    if (patch.contains(key))
      value = static_cast<int>(integer(patch, key, 0, 1000000));
  };
  update("positionX", info.pos.x);
  update("positionY", info.pos.y);
  update("scaleX", info.scale.x);
  update("scaleY", info.scale.y);
  update("rotation", info.rot);
  update("boundsWidth", info.bounds.x, 0);
  update("boundsHeight", info.bounds.y, 0);
  anchor("alignment", info.alignment);
  anchor("boundsAlignment", info.bounds_alignment);
  edge("cropLeft", crop.left);
  edge("cropRight", crop.right);
  edge("cropTop", crop.top);
  edge("cropBottom", crop.bottom);
  if (patch.contains("boundsType"))
    info.bounds_type = static_cast<obs_bounds_type>(indexOf(boundsTypes, text(patch, "boundsType")));
  if (patch.contains("cropToBounds"))
    info.crop_to_bounds = flag(patch, "cropToBounds");
  obs_sceneitem_defer_update_begin(item);
  obs_sceneitem_set_info2(item, &info);
  obs_sceneitem_set_crop(item, &crop);
  obs_sceneitem_defer_update_end(item);
}

Json row(obs_sceneitem_t *item) {
  auto *source = obs_sceneitem_get_source(item);
  Json result = identity(source, "source");
  result["sourceType"] = input(source) ? "OBS_SOURCE_TYPE_INPUT" : "OBS_SOURCE_TYPE_SCENE";
  result["inputKind"] = input(source) ? Json(obs_source_get_id(source)) : Json(nullptr);
  result["isGroup"] = input(source) ? Json(nullptr) : Json(obs_source_is_group(source));
  result["sceneItemId"] = obs_sceneitem_get_id(item);
  result["sceneItemIndex"] = obs_sceneitem_get_order_position(item);
  result["sceneItemEnabled"] = obs_sceneitem_visible(item);
  result["sceneItemLocked"] = obs_sceneitem_locked(item);
  result["sceneItemTransform"] = transform(item);
  result["sceneItemBlendMode"] = blendModes.at(obs_sceneitem_get_blending_mode(item));
  return result;
}

Json eventFor(obs_scene_t *scene, obs_sceneitem_t *item) {
  auto row = identity(obs_scene_get_source(scene), "scene");
  row["sceneItemId"] = obs_sceneitem_get_id(item);
  return row;
}

void unplace(obs_scene_t *scene, obs_sceneitem_t *item) {
  auto event = eventFor(scene, item);
  event.update(identity(obs_sceneitem_get_source(item), "source"));
  obs_sceneitem_remove(item);
  emit("SceneItemRemoved", std::move(event));
  dirty();
}

void reindex(obs_scene_t *scene, obs_sceneitem_t *item, const Json &data) {
  auto current = items(scene);
  auto index = static_cast<int>(integer(data, "sceneItemIndex", 0, current.size() - 1));
  obs_sceneitem_set_order_position(item, index);
  auto event = identity(obs_scene_get_source(scene), "scene");
  auto order = Json::array();
  for (const auto &entry : items(scene))
    order.push_back({{"sceneItemId", obs_sceneitem_get_id(entry)}, {"sceneItemIndex", order.size()}});
  event["sceneItems"] = std::move(order);
  emit("SceneItemListReindexed", std::move(event));
}
} // namespace

std::vector<OBSSceneItem> items(obs_scene_t *scene) {
  std::vector<OBSSceneItem> result;
  result.reserve(maxItems + 1);
  obs_scene_enum_items(
      scene,
      [](obs_scene_t *, obs_sceneitem_t *item, void *opaque) {
        auto &list = *static_cast<std::vector<OBSSceneItem> *>(opaque);
        list.emplace_back(item);
        return list.size() <= maxItems;
      },
      &result);
  if (result.size() > maxItems)
    fail(604, "Too many scene items.");
  return result;
}

bool placed(obs_source_t *source) {
  for (const auto &candidate : sources()) {
    auto *scene = obs_group_or_scene_from_source(candidate);
    if (!scene)
      continue;
    for (const auto &item : items(scene))
      if (obs_sceneitem_get_source(item) == source)
        return true;
  }
  return false;
}

void unplaceAll(obs_source_t *source) {
  for (const auto &candidate : sources()) {
    auto *scene = obs_group_or_scene_from_source(candidate);
    if (!scene)
      continue;
    for (const auto &item : items(scene))
      if (obs_sceneitem_get_source(item) == source)
        unplace(scene, item);
  }
}

int64_t place(obs_scene_t *scene, obs_source_t *source, bool enabled) {
  if (!input(source))
    fail(602, "Select an input to place.");
  const auto before = items(scene).size();
  if (before >= maxItems)
    fail(604, "Too many scene items.");
  OBSSceneItem item;
  if (enabled) {
    item = obs_scene_add(scene, source);
  } else {
    // A normal add followed by set_visible(false) still activates audio
    // inputs until their next audio block. Restore one initially hidden
    // placement on the render thread so no video tick can start playback.
    OBSDataArrayAutoRelease pending = obs_data_array_create();
    auto record = settings({{"source_uuid", obs_source_get_uuid(source)},
                            {"visible", false},
                            {"scale", {{"x", 1.0}, {"y", 1.0}}}});
    obs_data_array_push_back(pending, record);
    struct Insert {
      obs_scene_t *scene;
      obs_data_array_t *records;
    } insert{scene, pending};
    obs_queue_task(
        OBS_TASK_GRAPHICS,
        [](void *opaque) {
          auto &next = *static_cast<Insert *>(opaque);
          obs_scene_atomic_update(
              next.scene,
              [](void *records, obs_scene_t *scene) {
                obs_sceneitems_add(scene, static_cast<obs_data_array_t *>(records));
              },
              next.records);
        },
        &insert, true);
    auto after = items(scene);
    if (after.size() == before + 1)
      item = after.back();
  }
  if (!item)
    fail(701, "Could not add this source to the scene.");
  auto event = eventFor(scene, item);
  event.update(identity(source, "source"));
  event["sceneItemIndex"] = obs_sceneitem_get_order_position(item);
  emit("SceneItemCreated", std::move(event));
  dirty();
  return obs_sceneitem_get_id(item);
}

Json itemRequest(const std::string &method, const Json &data) {
  if (method == "GetSceneItemList" || method == "GetGroupSceneItemList") {
    Json list = Json::array();
    for (const auto &item : items(sceneFor(data, method == "GetGroupSceneItemList")))
      list.push_back(row(item));
    return {{"sceneItems", std::move(list)}};
  }
  auto *scene = obs_group_or_scene_from_source(lookup(data, "scene"));
  if (!scene)
    fail(602, "Choose a scene.");
  if (method == "CreateSceneItem") {
    bool enabled = !data.contains("sceneItemEnabled") || flag(data, "sceneItemEnabled");
    return {{"sceneItemId", place(scene, lookup(data, "source"), enabled)}};
  }
  if (method == "GetSceneItemId") {
    auto *source = lookup(data, "source");
    auto offset = data.contains("searchOffset") ? integer(data, "searchOffset", -1, maxItems) : 0;
    auto list = items(scene);
    if (offset == -1) {
      std::reverse(list.begin(), list.end());
      offset = 0;
    }
    for (const auto &item : list)
      if (obs_sceneitem_get_source(item) == source && offset-- == 0)
        return {{"sceneItemId", obs_sceneitem_get_id(item)}};
    fail(600, "The source has no matching scene item.");
  }
  auto id = integer(data, "sceneItemId", 0, 9007199254740991LL);
  OBSSceneItem item = obs_scene_find_sceneitem_by_id(scene, id);
  if (!item)
    fail(600, "Scene item no longer exists.");
  auto *source = obs_sceneitem_get_source(item);
  if (method == "GetSceneItemSource")
    return identity(source, "source");
  if (method == "GetSceneItemTransform")
    return {{"sceneItemTransform", transform(item)}};
  if (method == "GetSceneItemEnabled")
    return {{"sceneItemEnabled", obs_sceneitem_visible(item)}};
  if (method == "GetSceneItemLocked")
    return {{"sceneItemLocked", obs_sceneitem_locked(item)}};
  if (method == "GetSceneItemIndex")
    return {{"sceneItemIndex", obs_sceneitem_get_order_position(item)}};
  if (method == "GetSceneItemBlendMode")
    return {{"sceneItemBlendMode", blendModes.at(obs_sceneitem_get_blending_mode(item))}};
  auto event = eventFor(scene, item);
  if (method == "RemoveSceneItem") {
    unplace(scene, item);
    if (input(source) && !placed(source)) {
      auto removed = identity(source, "input");
      removeSource(source);
      emit("InputRemoved", std::move(removed));
    }
  } else if (method == "SetSceneItemTransform") {
    setTransform(item, object(data, "sceneItemTransform"));
    event["sceneItemTransform"] = transform(item);
    emit("SceneItemTransformChanged", std::move(event));
  } else if (method == "SetSceneItemEnabled") {
    bool enabled = flag(data, "sceneItemEnabled");
    if (obs_sceneitem_visible(item) == enabled)
      return Json::object();
    obs_sceneitem_set_visible(item, enabled);
    event["sceneItemEnabled"] = obs_sceneitem_visible(item);
    emit("SceneItemEnableStateChanged", std::move(event));
  } else if (method == "SetSceneItemLocked") {
    bool locked = flag(data, "sceneItemLocked");
    if (obs_sceneitem_locked(item) == locked)
      return Json::object();
    obs_sceneitem_set_locked(item, locked);
    event["sceneItemLocked"] = obs_sceneitem_locked(item);
    emit("SceneItemLockStateChanged", std::move(event));
  } else if (method == "SetSceneItemIndex") {
    reindex(scene, item, data);
  } else if (method == "SetSceneItemBlendMode") {
    auto mode = indexOf(blendModes, text(data, "sceneItemBlendMode"));
    obs_sceneitem_set_blending_mode(item, static_cast<obs_blending_type>(mode));
  } else {
    fail(204, "Unknown scene item command.");
  }
  dirty();
  return Json::object();
}
} // namespace stream3::engine::scenes
