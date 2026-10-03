export function getCheckedValue(name) {
  return document.querySelector('input[name="' + name + '"]:checked').value;
}

export function collectControlState() {
  const state = {};
  document.querySelectorAll(".options input, .options select").forEach(function (control) {
    if (control.type === "radio") {
      if (control.checked) state[control.name] = control.value;
      return;
    }
    state[control.id] = control.type === "checkbox" ? control.checked : control.value;
  });
  return state;
}

export function applyControlState(state) {
  document.querySelectorAll(".options input, .options select").forEach(function (control) {
    if (control.type === "radio") {
      if (control.name in state) control.checked = control.value === state[control.name];
      return;
    }
    if (!(control.id in state)) return;
    if (control.type === "checkbox") control.checked = Boolean(state[control.id]);
    else control.value = state[control.id];
  });
}

export function readOptions() {
  const controlState = collectControlState();
  return Object.assign({}, controlState, {
    maxDepth: Number(controlState.maxDepth),
    rootLabel: (controlState.rootLabel || "").trim() || "."
  });
}
