// Fabric, set up for this site: text that wraps at Thai word ends, top-left origins, site colours.
import { loadScript, VENDOR, words } from './appkit.js';

function patchFabric(F) {
  class ThaiBox extends F.Textbox {
    wordSplit(v) { return words(v); }
    _trail(word, li) { const l = word[word.length - 1]; return l && /\s/.test(l) ? this._measureWord([l], li, 0) : 0; }
    getGraphemeDataForRender(lines) {
      let largestWordWidth = 0;
      const wordsData = lines.map((line, li) => {
        let off = 0; const ws = this.wordSplit(line); if (!ws.length) return [{ word: [], width: 0 }];
        return ws.map((w) => { const word = this.graphemeSplit(w), width = this._measureWord(word, li, off); largestWordWidth = Math.max(largestWordWidth, width - this._trail(word, li)); off += word.length; return { word, width }; });
      });
      return { wordsData, largestWordWidth };
    }
    _wrapLine(li, want, { largestWordWidth, wordsData }, reserved = 0) {
      const max = Math.max(want - reserved, largestWordWidth, this.dynamicMinWidth), out = []; let line = [], width = 0;
      for (const { word, width: ww } of wordsData[li]) {
        if (line.length && width + ww - this._trail(word, li) > max + 0.5) { out.push(line); line = []; width = 0; }
        line = line.concat(word); width += ww;
      }
      out.push(line);
      if (largestWordWidth + reserved > this.dynamicMinWidth) this.dynamicMinWidth = largestWordWidth + reserved;
      return out;
    }
    missingNewlineOffset(li, skip) { return !skip && !this.isEndOfWrapping(li) ? 0 : 1; }
    _getLineLeftOffset(i) { const o = super._getLineLeftOffset(i), k = { center: 0.5, right: 1 }[this.textAlign]; return k && this._textLines[i] ? o + this._trail(this._textLines[i], i) * k : o; }
  }
  ThaiBox.type = 'Textbox'; F.classRegistry.setClass(ThaiBox); F.classRegistry.setClass(ThaiBox, 'textbox'); 
  const set = (cls, extra) => { cls.ownDefaults = { ...cls.ownDefaults, ...extra }; };
  set(F.FabricObject, { originX: 'left', originY: 'top' });
  set(F.InteractiveFabricObject, { originX: 'left', originY: 'top', cornerColor: '#1F5FBF', cornerStrokeColor: '#ffffff', borderColor: '#1F5FBF', transparentCorners: false, cornerSize: 11, cornerStyle: 'circle', borderScaleFactor: 1.5 });
  return ThaiBox;
}
let ThaiBox;
export async function fabricReady() {
  await loadScript(`${VENDOR}fabric.js`);
  if (!ThaiBox) ThaiBox = patchFabric(window.fabric);
  return new Proxy(window.fabric, { get: (t, k) => (k === 'ThaiBox' ? ThaiBox : t[k]) });
}
