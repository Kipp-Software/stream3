const previous = new Map();
setInterval(() => {
  const pads = [...navigator.getGamepads()].filter(Boolean).slice(0, 4);
  for (const index of previous.keys())
    if (!pads.some((pad) => pad.index === index)) previous.delete(index);
  for (const pad of pads) {
    const axes = pad.axes
      .slice(0, 32)
      .map((value) => Math.round(value * 100) / 100);
    const buttons = pad.buttons.slice(0, 64).map((value) => ({
      pressed: value.pressed,
      value: Math.round(value.value * 100) / 100,
    }));
    const old = previous.get(pad.index);
    if (old) {
      for (let axis = 0; axis < axes.length; axis++)
        if (axes[axis] !== old.axes[axis])
          window.liveController.send("controller-axis", {
            controller: pad.id.slice(0, 200),
            index: pad.index,
            axis,
            value: axes[axis],
          });
      for (let button = 0; button < buttons.length; button++)
        if (
          buttons[button].pressed !== old.buttons[button]?.pressed ||
          buttons[button].value !== old.buttons[button]?.value
        )
          window.liveController.send("controller-button", {
            controller: pad.id.slice(0, 200),
            index: pad.index,
            button,
            ...buttons[button],
          });
    }
    if (old && pad.mapping === "standard" && buttons.length >= 16) {
      const x = Number(buttons[15].pressed) - Number(buttons[14].pressed),
        y = Number(buttons[13].pressed) - Number(buttons[12].pressed);
      const oldX =
          Number(old.buttons[15]?.pressed) - Number(old.buttons[14]?.pressed),
        oldY =
          Number(old.buttons[13]?.pressed) - Number(old.buttons[12]?.pressed);
      if (x !== oldX || y !== oldY)
        window.liveController.send("controller-hat", {
          controller: pad.id.slice(0, 200),
          index: pad.index,
          hat: 0,
          x,
          y,
        });
    }
    previous.set(pad.index, { axes, buttons });
  }
}, 50);
