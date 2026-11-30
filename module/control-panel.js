import { ControlPanelLight } from "./light-settings.js";

const MODULE_ID = "bm-lampe-torche";
const GLOBAL_API_KEY = "BmLampeTorche";
const LIGHT_MODELS_SETTING = "lightModels";
const TOKEN_BUTTON_SETTING = "tokenButton";
const LIGHT_ICON_SETTING = "lightIcon";
const DEFAULT_LIGHT_MODEL_SETTING = "defaultLightModel";
const MAX_LIGHT_RADIUS_SETTING = "maxLightRadius";
const BaseFormApplication = globalThis.foundry?.appv1?.api?.FormApplication ?? globalThis.FormApplication;

export const DEFAULT_LIGHT_MODELS = {
  torchLight: {
    name: "agnostic-light.ui.torchLight",
    dim: 1.5,
    bright: 1.5,
    color: "#ff9a3c",
    angle: 360,
    alpha: 0.5,
    animation: { type: null },
    intensity: 0.5
  },
  lamp: {
    name: "agnostic-light.ui.lamp",
    dim: 2,
    bright: 2,
    color: "#ffffff",
    angle: 60,
    alpha: 0.5,
    animation: { type: null },
    intensity: 0.5
  }
};

if (typeof Handlebars !== "undefined" && !Handlebars.helpers?.eq) {
  Handlebars.registerHelper("eq", (a, b) => a === b);
}

Hooks.once("init", async function () {
  console.log(`${MODULE_ID} | registering torch-only settings`);

  async function resetTorchPresets() {
    const lm = clampAllLightModels(foundry.utils.duplicate(DEFAULT_LIGHT_MODELS));
    await game.settings.set(MODULE_ID, LIGHT_MODELS_SETTING, lm);

    if (window[GLOBAL_API_KEY]) {
      window[GLOBAL_API_KEY].models = foundry.utils.duplicate(lm);
    }

    Hooks.callAll(`${MODULE_ID}:presetsReset`, { light: lm });
    ui.notifications.info(game.i18n.localize("agnostic-light.notifications.resetDone"));
  }

  class BmLampeTorcheResetNow extends (BaseFormApplication ?? class {}) {
    async render(force, options) {
      await resetTorchPresets();
      return this;
    }
  }

  game.settings.register(MODULE_ID, LIGHT_MODELS_SETTING, {
    name: "Torch Light Models",
    hint: "Stores the configuration for torch light presets.",
    scope: "world",
    config: false,
    type: Object,
    default: DEFAULT_LIGHT_MODELS,
    // Every client (players included) reads the presets the GM has just saved.
    onChange: value => {
      const api = window[GLOBAL_API_KEY];
      if (!api) return;
      api.models = clampAllLightModels(sanitizeModels(foundry.utils.duplicate(value || {}), DEFAULT_LIGHT_MODELS, { strict: true }));
    }
  });

  game.settings.register(MODULE_ID, TOKEN_BUTTON_SETTING, {
    name: game.i18n.localize("agnostic-light.controlPanel.tokenButton"),
    hint: game.i18n.localize("agnostic-light.controlPanel.tokenButtonhint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, LIGHT_ICON_SETTING, {
    name: game.i18n.localize("agnostic-light.controlPanel.lightIcon"),
    hint: game.i18n.localize("agnostic-light.controlPanel.lightIcon"),
    scope: "world",
    config: true,
    type: String,
    choices: {
      feu: game.i18n.localize("agnostic-light.controlPanel.lightIconfeu"),
      lampe: game.i18n.localize("agnostic-light.controlPanel.lightIconlampe")
    },
    default: "feu"
  });

  game.settings.register(MODULE_ID, DEFAULT_LIGHT_MODEL_SETTING, {
    name: game.i18n.localize("agnostic-light.controlPanel.defaultLightModel"),
    hint: game.i18n.localize("agnostic-light.controlPanel.defaultLightModelHint"),
    scope: "world",
    config: true,
    type: String,
    choices: getDefaultLightModelChoices(),
    default: "torchLight"
  });

  game.settings.register(MODULE_ID, MAX_LIGHT_RADIUS_SETTING, {
    name: "Rayon maximal de torche",
    hint: "Plafond applique aux rayons Tamise/Lumineux (en unites de scene). Mettre 0 pour aucune limite.",
    scope: "world",
    config: false,
    type: Number,
    default: 60
  });

  game.settings.registerMenu(MODULE_ID, "openControlPanel", {
    name: game.i18n.localize("agnostic-light.controlPanel.torchSettings"),
    label: game.i18n.localize("agnostic-light.controlPanel.config"),
    hint: game.i18n.localize("agnostic-light.controlPanel.confighint"),
    icon: "fa-solid fa-flashlight",
    type: ControlPanelLight,
    restricted: true
  });

  game.settings.registerMenu(MODULE_ID, "resetPresets", {
    name: game.i18n.localize("agnostic-light.controlPanel.resetPresetsName"),
    label: game.i18n.localize("agnostic-light.controlPanel.resetPresetsLabel"),
    hint: game.i18n.localize("agnostic-light.controlPanel.resetPresetsHint"),
    icon: "fas fa-undo",
    type: BmLampeTorcheResetNow,
    restricted: true
  });
});

Hooks.once("ready", async () => {
  const savedLight = foundry.utils.duplicate(game.settings.get(MODULE_ID, LIGHT_MODELS_SETTING) || {});
  const fixedLight = clampAllLightModels(sanitizeModels(savedLight, DEFAULT_LIGHT_MODELS, { strict: true }));
  const configuredDefaultModel = String(game.settings.get(MODULE_ID, DEFAULT_LIGHT_MODEL_SETTING) || "").trim();
  const validDefaultModel = resolveValidDefaultLightModel(configuredDefaultModel, fixedLight);

  // The API exists before any write, and only the GM writes the world settings: a player
  // cannot, and a failed write used to leave the lamp buttons without their API.
  window[GLOBAL_API_KEY] = {
    models: fixedLight,

    openControlPanel(options = {}) {
      const app = new ControlPanelLight(options);
      app.render(true);
      return app;
    },

    async applyLight(token, lightKey) {
      const preset = this.models[lightKey];
      if (!preset) return;
      const normalizedPreset = clampLightPreset(preset);
      await token.document.update({
        light: {
          dim: normalizedPreset.dim,
          bright: normalizedPreset.bright,
          color: normalizedPreset.color,
          angle: normalizedPreset.angle,
          alpha: normalizedPreset.alpha,
          intensity: normalizedPreset.intensity,
          animation: normalizedPreset.animation
        },
        [`flags.${MODULE_ID}.lightIconState`]: "on"
      });
    },

    async resetLight(token) {
      const oldLight = token.document.getFlag(MODULE_ID, "base_light");
      await token.document.update({
        light: oldLight ?? {},
        [`flags.${MODULE_ID}.lightIconState`]: "off"
      });
    }
  };

  if (!game.user?.isGM) return;
  try {
    if (!objectsEqual(savedLight, fixedLight)) {
      await game.settings.set(MODULE_ID, LIGHT_MODELS_SETTING, fixedLight);
      ui.notifications.info(game.i18n.localize("agnostic-light.notifications.lightReset"));
    }
    if (validDefaultModel && validDefaultModel !== configuredDefaultModel) {
      await game.settings.set(MODULE_ID, DEFAULT_LIGHT_MODEL_SETTING, validDefaultModel);
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | presets repair failed`, error);
  }
});

function objectsEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function getDefaultLightModelChoices() {
  const choices = {};
  for (const [key, model] of Object.entries(DEFAULT_LIGHT_MODELS)) {
    choices[key] = game.i18n.localize(model.name);
  }
  return choices;
}

function resolveValidDefaultLightModel(candidate, models = {}) {
  const normalized = String(candidate || "").trim();
  if (normalized && Object.prototype.hasOwnProperty.call(models, normalized)) return normalized;
  if (Object.prototype.hasOwnProperty.call(models, "torchLight")) return "torchLight";
  return Object.keys(models).find(Boolean) || "torchLight";
}

function sanitizeModels(saved, defaults, { strict = true } = {}) {
  const result = {};
  for (const [key, defModel] of Object.entries(defaults)) {
    const candidate = saved?.[key];
    if (!isPlainObject(candidate)) {
      result[key] = foundry.utils.duplicate(defModel);
      continue;
    }

    if (strict) {
      const mismatch = Object.entries(defModel).some(([k, v]) => {
        if (!(k in candidate)) return true;
        if (v !== null && typeof v === "object") return !isPlainObject(candidate[k]);
        return (candidate[k] !== null && typeof candidate[k] !== typeof v);
      });
      result[key] = mismatch
        ? foundry.utils.duplicate(defModel)
        : mergeModelWithFallback(defModel, candidate, key);
    } else {
      result[key] = mergeModelWithFallback(defModel, candidate, key);
    }
  }
  return result;
}

function mergeModelWithFallback(defModel, candidate, modelKey = "") {
  try {
    return foundry.utils.mergeObject(foundry.utils.duplicate(defModel), candidate, {
      inplace: false,
      insertKeys: true,
      insertValues: true,
      overwrite: true,
      // Old worlds can contain mixed types; let clamp/normalization sanitize values.
      enforceTypes: false
    });
  } catch (error) {
    console.warn(`${MODULE_ID} | Invalid light preset "${modelKey}", default restored.`, error);
    return foundry.utils.duplicate(defModel);
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getConfiguredMaxLightRadius() {
  const raw = Number(game.settings?.get?.(MODULE_ID, MAX_LIGHT_RADIUS_SETTING));
  if (!Number.isFinite(raw)) return null;
  if (raw <= 0) return null;
  return raw;
}

function clampLightRadius(value, maxRadius = null) {
  const numeric = Number(value);
  const clampedMin = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
  if (!(Number.isFinite(maxRadius) && maxRadius > 0)) return clampedMin;
  return Math.min(clampedMin, maxRadius);
}

function clampLightPreset(preset = {}) {
  const maxRadius = getConfiguredMaxLightRadius();
  const dim = clampLightRadius(preset.dim, maxRadius);
  const bright = clampLightRadius(preset.bright, maxRadius);
  const animationType = normalizeAnimationType(preset.animation?.type);
  return {
    ...preset,
    dim: Math.max(dim, bright),
    bright,
    color: normalizeColorValue(preset.color, "#ffffff"),
    angle: Math.round(clampNumber(preset.angle, 0, 360, 360)),
    alpha: clampNumber(preset.alpha, 0, 1, 0.5),
    intensity: clampNumber(preset.intensity, 0, 1, 0.5),
    animation: animationType
      ? {
          type: animationType,
          speed: Math.round(clampNumber(preset.animation?.speed, 0, 10, 3)),
          intensity: Math.round(clampNumber(preset.animation?.intensity, 0, 10, 3))
        }
      : { type: null }
  };
}

function clampAllLightModels(models = {}) {
  const next = {};
  for (const [key, model] of Object.entries(models)) {
    next[key] = clampLightPreset(model);
  }
  return next;
}

function clampNumber(value, min, max, fallback) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? numeric : fallback;
  if (!Number.isFinite(safe)) return fallback;
  return Math.min(Math.max(safe, min), max);
}

function normalizeColorValue(value, fallback = "#ffffff") {
  const candidate = String(value ?? "").trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(candidate)) return candidate;
  return fallback;
}

function normalizeAnimationType(value) {
  const candidate = String(value ?? "").trim();
  if (!candidate || candidate === "none") return null;
  const animations = CONFIG?.Canvas?.lightAnimations || {};
  if (!Object.keys(animations).length) return candidate;
  return Object.prototype.hasOwnProperty.call(animations, candidate) ? candidate : null;
}
