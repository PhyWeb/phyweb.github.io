const createMockElement = () => {
  const children = [];
  const el = {
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    children,
    parentElement: null,
    classList: {
      add: () => {},
      remove: () => {},
      toggle: () => {},
      contains: () => false
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    setAttribute: () => {},
    removeAttribute: () => {},
    appendChild: (child) => {
      if (child && typeof child === 'object') {
        child.parentElement = el;
        children.push(child);
      }
      return child;
    },
    remove: () => {
      el.parentElement = null;
    }
  };
  return el;
};

const docEventTarget = new EventTarget();

if (!global.document) {
  global.document = {
    addEventListener: (type, listener, options) => docEventTarget.addEventListener(type, listener, options),
    removeEventListener: (type, listener, options) => docEventTarget.removeEventListener(type, listener, options),
    dispatchEvent: (event) => docEventTarget.dispatchEvent(event),
    querySelector: (sel) => (global.__querySelectorOverride ? global.__querySelectorOverride(sel) : createMockElement()),
    querySelectorAll: (sel) => (global.__querySelectorAllOverride ? global.__querySelectorAllOverride(sel) : []),
    getElementById: (id) => (global.__getElementByIdOverride ? global.__getElementByIdOverride(id) : createMockElement()),
    createElement: (tag) => (global.__createElementOverride ? global.__createElementOverride(tag) : createMockElement()),
    createDocumentFragment: () => createMockElement(),
    body: createMockElement()
  };
} else {
  if (!global.document.addEventListener) {
    global.document.addEventListener = (type, listener, options) => docEventTarget.addEventListener(type, listener, options);
    global.document.removeEventListener = (type, listener, options) => docEventTarget.removeEventListener(type, listener, options);
    global.document.dispatchEvent = (event) => docEventTarget.dispatchEvent(event);
  }
  const origQS = global.document.querySelector;
  global.document.querySelector = (sel) => (global.__querySelectorOverride ? global.__querySelectorOverride(sel) : (origQS ? origQS(sel) : createMockElement()));
  if (!global.document.createElement) global.document.createElement = (tag) => (global.__createElementOverride ? global.__createElementOverride(tag) : createMockElement());
  if (!global.document.createDocumentFragment) global.document.createDocumentFragment = () => createMockElement();
  if (!global.document.body) global.document.body = createMockElement();
}

if (!global.window) {
  global.window = global;
}
if (!global.window.location) {
  global.window.location = { hostname: 'localhost', href: '' };
}

// Mock minimal pour localStorage
if (!global.localStorage || typeof global.localStorage.clear !== 'function') {
  let store = {};
  global.localStorage = {
    getItem: (key) => (store[key] !== undefined ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; }
  };
}

// Mock minimal pour Highcharts (génération de clés uniques pour Model et chargement de Grapher)
if (!global.Highcharts) {
  global.Highcharts = {
    uniqueKey: () => 'model-' + Math.random().toString(36).slice(2),
    getOptions: () => ({ colors: ['#2caffe', '#544fc5', '#00e272', '#fe6a35'] }),
    Axis: function() {},
    wrap: function(obj, method, func) {
      const orig = obj[method];
      obj[method] = function(...args) {
        return func.call(this, orig ? orig.bind(this) : () => {}, ...args);
      };
    },
    SVGRenderer: function() {}
  };
  global.Highcharts.Axis.prototype = {
    setExtremes: function(min, max) {
      this.min = min;
      this.max = max;
      this.userMin = min;
      this.userMax = max;
    }
  };
  global.Highcharts.SVGRenderer.prototype = { symbols: {} };
} else {
  if (!global.Highcharts.getOptions) {
    global.Highcharts.getOptions = () => ({ colors: ['#2caffe', '#544fc5', '#00e272', '#fe6a35'] });
  }
  if (!global.Highcharts.Axis) {
    global.Highcharts.Axis = function() {};
    global.Highcharts.Axis.prototype = {
      setExtremes: function(min, max) {
        this.min = min;
        this.max = max;
        this.userMin = min;
        this.userMax = max;
      }
    };
  }
  if (!global.Highcharts.wrap) {
    global.Highcharts.wrap = function(obj, method, func) {
      const orig = obj[method];
      obj[method] = function(...args) {
        return func.call(this, orig ? orig.bind(this) : () => {}, ...args);
      };
    };
  }
  if (!global.Highcharts.SVGRenderer) {
    global.Highcharts.SVGRenderer = function() {};
    global.Highcharts.SVGRenderer.prototype = { symbols: {} };
  }
}

// Chargement de Math.js en global tel qu'il est présent dans le navigateur
if (!global.math) {
  const mathModule = await import('../../common/math.js/math.min.js');
  global.math = mathModule.default || mathModule;
}

// Mock minimal pour Handsontable (renderers)
if (!global.Handsontable) {
  global.Handsontable = {
    renderers: {
      getRenderer: () => (instance, td, row, col, prop, value, cellProperties) => {
        if (td) td.textContent = value;
      }
    }
  };
} else if (!global.Handsontable.renderers) {
  global.Handsontable.renderers = {
    getRenderer: () => (instance, td, row, col, prop, value, cellProperties) => {
      if (td) td.textContent = value;
    }
  };
}

