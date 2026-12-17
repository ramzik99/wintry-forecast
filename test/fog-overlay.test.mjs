import test from 'node:test';
import assert from 'node:assert/strict';
import {fogViewKey, setFogCanvasVisible, sizeFogCanvas, mountFogCanvas} from '../src/fogOverlay.mjs';

test('camera keys invalidate stale rendering after pan, zoom, tilt or resize', () => {
  let lng=35.8, width=1000, zoom=9, pitch=0;
  const map={
    getSize:()=>({x:width,y:700}), getCenter:()=>({lat:32,lng}), getZoom:()=>zoom,
    maplibreMap:{getBearing:()=>0, getPitch:()=>pitch},
  };
  const keys=[fogViewKey(map)];
  lng-=.15; keys.push(fogViewKey(map));
  zoom++; keys.push(fogViewKey(map));
  pitch=20; keys.push(fogViewKey(map));
  width=800; keys.push(fogViewKey(map));
  assert.equal(new Set(keys).size,5);
});

test('fog canvas uses CSS pixel dimensions and remains hidden despite host canvas styling', () => {
  const style={setProperty(name,value,priority){this[name]=[value,priority]}};
  const canvas={ style };
  sizeFogCanvas(canvas,{x:390,y:844});
  assert.equal(style.width,'390px');
  assert.equal(style.height,'844px');
  setFogCanvasVisible(canvas,false);
  assert.equal(canvas.hidden,true);
  assert.deepEqual(style.display,['none','important']);
  setFogCanvasVisible(canvas,true);
  assert.equal(canvas.hidden,false);
  assert.deepEqual(style.display,['block','important']);
});

test('reloading the plugin mounts only one fog overlay on the native surface', () => {
  const active={}, stale={remove(){this.removed=true}};
  const surface={appendChild(el){this.el=el}};
  const root={querySelectorAll:()=>[stale,active]};
  mountFogCanvas(active,{getContainer:()=>root,maplibreMap:{getCanvasContainer:()=>surface}});
  assert.equal(stale.removed,true);
  assert.equal(surface.el,active);
});
