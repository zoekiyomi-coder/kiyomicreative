/* Small renderer for the portfolio pages: fills the page template from each page's Component class. */
(function () {
  'use strict';
  var HOLE = /\{\{\s*([^}]*?)\s*\}\}/g;
  var ONE = /^\s*\{\{\s*([^}]*?)\s*\}\}\s*$/;

  function lookup(expr, scope) {
    expr = expr.trim();
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (/^(['"]).*\1$/.test(expr)) return expr.slice(1, -1);
    var parts = expr.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) {
      if (v == null) return undefined;
      v = v[parts[i]];
    }
    return v;
  }
  function str(v) { return v == null || v === false ? '' : String(v); }

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (u, cb) {
    if (typeof u === 'function') u = u(this.state, this.props);
    if (u) this.state = Object.assign({}, this.state, u);
    schedule(this, cb);
  };
  DCLogic.prototype.forceUpdate = function (cb) { schedule(this, cb); };
  window.DCLogic = DCLogic;

  var pending = false, cbs = [];
  function schedule(inst, cb) {
    if (cb) cbs.push(cb);
    if (pending) return;
    pending = true;
    Promise.resolve().then(function () {
      pending = false;
      update(inst);
      var c = cbs; cbs = [];
      c.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
    });
  }

  function listen(el, type) {
    el._l = el._l || {};
    if (el._l[type]) return;
    el._l[type] = true;
    el.addEventListener(type, function (e) { var f = el._h && el._h[type]; if (typeof f === 'function') f(e); });
  }

  function renderNodes(nodes, scope, out) {
    for (var i = 0; i < nodes.length; i++) renderNode(nodes[i], scope, out);
    return out;
  }

  function renderNode(node, scope, out) {
    if (node.nodeType === 3) {
      var t = node.data;
      out.push(document.createTextNode(t.indexOf('{{') < 0 ? t : t.replace(HOLE, function (_, p) { return str(lookup(p, scope)); })));
      return;
    }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === 'sc-for') {
      var m = ONE.exec(node.getAttribute('list') || '');
      var list = m ? lookup(m[1], scope) : null;
      var as = node.getAttribute('as') || 'item';
      if (list && list.length) {
        for (var k = 0; k < list.length; k++) {
          var s = Object.create(scope);
          s[as] = list[k];
          s.$index = k;
          renderNodes(node.childNodes, s, out);
        }
      }
      return;
    }
    if (tag === 'sc-if') {
      var mv = ONE.exec(node.getAttribute('value') || '');
      var val = mv ? lookup(mv[1], scope) : node.getAttribute('value');
      if (val) renderNodes(node.childNodes, scope, out);
      return;
    }
    var el = node.cloneNode(false);
    var attrs = Array.prototype.slice.call(node.attributes);
    for (var a = 0; a < attrs.length; a++) {
      var name = attrs[a].name, value = attrs[a].value;
      if (name.indexOf('hint-') === 0) { el.removeAttribute(name); continue; }
      if (value.indexOf('{{') < 0) continue;
      var one = ONE.exec(value);
      if (name.length > 2 && name.indexOf('on') === 0) {
        el.removeAttribute(name);
        var fn = one ? lookup(one[1], scope) : null;
        el._h = el._h || {};
        el._h[name.slice(2)] = fn;
        continue;
      }
      if (name === 'ref') {
        el.removeAttribute(name);
        el._ref = one ? lookup(one[1], scope) : null;
        continue;
      }
      if (one) {
        var v = lookup(one[1], scope);
        if (v === false || v == null || typeof v === 'function') el.removeAttribute(name);
        else if (v === true) el.setAttribute(name, '');
        else el.setAttribute(name, String(v));
      } else {
        el.setAttribute(name, value.replace(HOLE, function (_, p) { return str(lookup(p, scope)); }));
      }
    }
    if (el._h) for (var type in el._h) listen(el, type);
    var kids = renderNodes(node.localName === 'template' ? node.content.childNodes : node.childNodes, scope, []);
    for (var c = 0; c < kids.length; c++) el.appendChild(kids[c]);
    out.push(el);
  }

  function collectRefs(n, refs) {
    if (n.nodeType !== 1) return;
    if (n._ref) refs.push([n, n._ref]);
    for (var c = n.firstChild; c; c = c.nextSibling) collectRefs(c, refs);
  }

  function same(o, n) { return o.nodeType === n.nodeType && (o.nodeType !== 1 || o.nodeName === n.nodeName); }

  function patch(parent, newKids, refs) {
    var old = Array.prototype.slice.call(parent.childNodes);
    for (var i = 0; i < newKids.length; i++) {
      var o = old[i], n = newKids[i];
      if (!o) { parent.appendChild(n); collectRefs(n, refs); continue; }
      if (!same(o, n)) { parent.replaceChild(n, o); collectRefs(n, refs); continue; }
      if (o.nodeType === 3) { if (o.data !== n.data) o.data = n.data; continue; }
      if (o.nodeType !== 1) continue;
      var na = n.attributes, oa = o.attributes, j;
      for (j = oa.length - 1; j >= 0; j--) if (!n.hasAttribute(oa[j].name)) o.removeAttribute(oa[j].name);
      for (j = 0; j < na.length; j++) if (o.getAttribute(na[j].name) !== na[j].value) o.setAttribute(na[j].name, na[j].value);
      o._h = n._h;
      if (o._h) for (var type in o._h) listen(o, type);
      if (n._ref) refs.push([o, n._ref]);
      patch(o, Array.prototype.slice.call(n.childNodes), refs);
    }
    for (var r = old.length - 1; r >= newKids.length; r--) parent.removeChild(old[r]);
  }

  var root, tpl;
  function update(inst) {
    var vals;
    try { vals = inst.renderVals(); } catch (e) { console.error(e); return; }
    var kids = renderNodes(tpl.content.childNodes, vals || {}, []);
    var refs = [];
    patch(root, kids, refs);
    refs.forEach(function (r) { if (typeof r[1] === 'function') try { r[1](r[0]); } catch (e) { console.error(e); } });
  }

  window.DC = {
    mount: function (Component) {
      root = document.getElementById('dc-root');
      tpl = document.getElementById('dc-tpl');
      var inst = new Component({});
      if (!inst.state) inst.state = {};
      update(inst);
      if (typeof inst.componentDidMount === 'function') inst.componentDidMount();
      window.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && inst.state && inst.state.lb) inst.setState({ lb: null });
      });
    }
  };
})();
