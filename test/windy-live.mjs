import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

await mkdir('test-output', { recursive: true });
const url = 'data:text/javascript;base64,' + (await readFile('dist/plugin.js')).toString('base64');
const browser = await chromium.launch({headless:true, executablePath:process.env.FOG_CHROMIUM_PATH || undefined, args:['--enable-unsafe-swiftshader', '--use-angle=swiftshader']});
try {
  for (const mobile of [false, true]) {
    const device = mobile ? 'mobile' : 'desktop';
    const page = await browser.newPage(mobile
      ? { viewport:{width:390,height:844}, isMobile:true, hasTouch:true, timezoneId:'Asia/Amman' }
      : { viewport:{width:1365,height:1000}, timezoneId:'Asia/Amman' });
    try {
      await page.goto('https://www.windy.com/', {waitUntil:'domcontentloaded',timeout:60_000});
      await page.waitForFunction(() => window.W?.map?.map?.maplibreMap && window.W?.fetch?.getMeteogramForecastData, null, {timeout:60_000});
      const diagnostics = await page.evaluate(async () => {
        W.store.set('product','ecmwf');
        W.store.set('particlesAnim','off');
        W.map.map.setView([52.08,5.14],7,{animate:false});
        const calendar = await W.products.ecmwf.getCalendar();
        const time = calendar.timestamps.find(t=>t>=Date.now());
        W.store.set('timestamp',time);
        const model = W.products.ecmwf;
        const point = await W.fetch.getMeteogramForecastData('ecmwf',{lat:52.08,lon:5.14,step:1});
        const fields = Object.keys(point?.data?.data ?? {});
        const params = await Promise.all(['temp','dewpoint','wind', 'visibility'].filter(key=>model.overlays.includes(key)).map(async overlay => {
          const {product,level,path,refTime} = await W.renderUtils.createFullRenderingParams(overlay,{product:'ecmwf',overlay,level:'surface'},time);
          return {overlay,product,level,path,refTime};
        }));
        return { overlays: model.overlays.filter(item=>['temp','dewpoint','wind'].includes(item)), fields: fields.filter(key=>key==='hours'||key.endsWith('-surface')), params };
      });
      console.log(device, JSON.stringify(diagnostics));
      await page.evaluate(async bundle => {
        const mod = await import(bundle), config = mod.__pluginConfig;
        const host = new W.ExternalSveltePlugin.ExternalSveltePlugin({ident:config.name}, {...config, url:bundle});
        W.plugins[config.name] = host;
        window.fogHost = host;
        await host.open({params:{},disableOpeningAnimation:true});
      }, url);
      await page.getByRole('region', {name:'Fog Forecast'}).waitFor({timeout:45_000});
      await page.getByTestId('fog-zoom-hint').waitFor();
      const canvas = page.locator('canvas[data-fog-forecast-map]');
      await page.getByTestId('fog-map-ready').waitFor({timeout:35000});
      assert.ok(await canvas.isVisible());
      assert.equal(Number(await canvas.getAttribute('data-terrain-samples')),0);
      assert.ok(Number(await canvas.getAttribute('data-available-samples'))>0);
      assert.match(await page.getByTestId('fog-source').innerText(),/^Model surface/);
      assert.equal(await page.locator('.fog-key').count(),1);
      const zoomButton = page.getByRole('button', {name:'Zoom in', exact:true}).and(page.locator('.zoom-hint button'));
      if (mobile) assert.ok((await zoomButton.boundingBox()).height >= 44);
      await zoomButton.click();
      await page.waitForFunction(() => W.map.map.getZoom() >= 8);
      await page.evaluate(()=>W.map.map.setView([32.021,35.791],9,{animate:false}));
      await page.waitForFunction(() => document.querySelector('[data-testid="fog-map-ready"]') || document.querySelector('.fog-panel .warning'), null, {timeout:45_000});
      assert.equal(await page.getByTestId('fog-map-ready').count(),1,await page.locator('.fog-panel').innerText());
      if (!Number(await canvas.getAttribute('data-available-samples'))) {
        assert.equal(await canvas.isVisible(), false, 'An unavailable viewport must not paint over Windy');
        await page.evaluate(()=>W.map.map.setView([46.56,12.10],9,{animate:false}));
        await page.getByTestId('fog-map-ready').waitFor({timeout:45_000});
      }

      assert.ok(await canvas.isVisible());
      assert.equal(await canvas.evaluate(el => getComputedStyle(el).imageRendering),'pixelated');
      assert.ok(await canvas.evaluate(el=>el.width > 128 && el.height > 96));
      assert.equal(await canvas.count(),1);
      const overlayMatchesViewport = await canvas.evaluate(el => {
        const {x,y} = W.map.map.getSize();
        return Math.abs(el.clientWidth - x) <= 1 && Math.abs(el.clientHeight - y) <= 1;
      });
      assert.ok(overlayMatchesViewport,'The canvas must align with Windy’s CSS-pixel viewport');
      const density = await canvas.evaluate(el => ({
        cols:Number(el.dataset.fogCols), rows:Number(el.dataset.fogRows),
        width:el.clientWidth, height:el.clientHeight,
      }));
      assert.ok(density.cols * density.rows <= 60_000);
      assert.ok(density.width / density.cols <= 6 && density.height / density.rows <= 6,
        'The detailed map should sample at least every six CSS pixels on desktop and mobile');

      console.log('Fuheis samples', await canvas.evaluate(el=>({...el.dataset})));
      const covered = Number(await canvas.getAttribute('data-available-samples'));
      assert.equal(await page.getByText('No estimate',{exact:true}).count(), covered < density.cols * density.rows ? 1 : 0);
      assert.match(await page.getByTestId('fog-map-ready').innerText(), /Valid/);
      assert.ok(Number(await canvas.getAttribute('data-available-samples')) > 0);
      assert.ok(Number(await canvas.getAttribute('data-wind-samples')) > 0, 'ECMWF map data must include wind samples');
      const key = await page.locator('.fog-key').evaluate(el => ({
        background: getComputedStyle(el).backgroundColor,
        label: getComputedStyle(el.querySelector('span')).color,
        position: getComputedStyle(el).position,
      }));
      assert.deepEqual(key, { background:'rgba(0, 0, 0, 0)', label:'rgb(219, 233, 250)', position:'static' });
      await page.evaluate(()=>window.fogHost.svelteApp.onopen({lat:32.021,lon:35.791}));
      const pointStatus = page.getByTestId('fog-point-ready').or(page.getByTestId('fog-point-unsupported'));
      await pointStatus.waitFor({timeout:30_000});
      const panel = page.getByRole('region',{name:'Fog Forecast'});
      const values = panel.locator('.point-values');
      if (await page.getByTestId('fog-point-ready').count()) {
        const weather = await panel.locator('.point-weather').innerText();
        console.log('Fuheis point',weather);
        if (Number(await canvas.getAttribute('data-visibility-samples'))===covered)
          assert.match(weather,/Visibility [0-9.]+ (km|m)/);
        assert.deepEqual(await values.locator('dt').allTextContents(), ['Temperature','Dew point','T − Td']);
        for (const value of await values.locator('dd').allTextContents()) assert.match(value, /^-?[\d.]+ °C$/);
        assert.match(await panel.getByTestId('fog-terrain-point').innerText(),/^(Terrain-adjusted|Model surface) forecast$/);
      } else {
        assert.equal(await values.count(),0, 'Missing surface data must not show estimates');
        assert.match(await pointStatus.innerText(), /Surface data unavailable/);
      }
      assert.equal(await panel.getByRole('table').count(),0);
      assert.equal(await panel.getByRole('checkbox').count(),0);
      const box = await panel.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'Panel must fit its viewport');
      if (mobile) {
        assert.ok(box.height <= page.viewportSize().height * .40, 'Mobile panel must leave most of the map available');
        assert.ok((await panel.getByRole('button',{name:'Refresh',exact:true}).boundingBox()).height >= 44);
      }
      await panel.getByText('Next 24 hours',{exact:true}).click();
      const forecastRows = panel.locator('.table-wrap tbody tr');
      assert.ok(await forecastRows.count()>1);
      await forecastRows.nth(1).getByRole('button').click();
      await page.waitForFunction(() => !document.querySelector('.map-status') && document.querySelector('[data-testid="fog-map-ready"]'), null, {timeout:35_000});
      await panel.getByRole('button',{name:'Refresh',exact:true}).click();
      await page.getByTestId('fog-map-ready').waitFor({timeout:35_000});
      await page.getByTestId('fog-point-ready').or(page.getByTestId('fog-point-unsupported')).waitFor({timeout:30_000});
      await panel.getByRole('button',{name:'Minimize Fog Forecast'}).click();
      assert.equal(await panel.count(),0);
      assert.ok(await canvas.isVisible(), 'Map shading remains visible with the panel minimized');
      await page.getByRole('button',{name:'Fog Forecast',exact:true}).click();
      await panel.waitFor();
      await page.screenshot({path:'test-output/fog-'+device+'.png'});
      const lockedTime = await page.evaluate(() => W.store.get('timestamp'));
      for (const zoom of [8, 11, 9]) {
        await page.evaluate(z => W.map.map.setView([46.56,12.10],z,{animate:false}), zoom);
        await page.waitForFunction(z => {
          const canvas = document.querySelector('canvas[data-fog-forecast-map]');
          const ready = document.querySelector('[data-testid="fog-map-ready"]');
          return !!ready && canvas?.dataset.fogZoom === String(z);
        }, zoom, {timeout:30_000});
        assert.equal(await page.evaluate(() => W.store.get('timestamp')), lockedTime);
        assert.equal(await page.getByTestId('fog-map-ready').count(), 1);
        const count = Number(await canvas.getAttribute('data-available-samples'));
        assert.equal(await canvas.isVisible(), count > 0, 'A wholly unavailable frame must not shade the basemap');
        await page.screenshot({path:'test-output/fog-'+device+'-zoom-'+zoom+'.png'});
      }

      console.log(device + ' automatic shading, terrain, point forecast, and compact controls verified.');
    } catch (error) {
      await page.screenshot({path:'test-output/fog-'+device+'-failure.png'}).catch(()=>{});
      console.log(await page.locator('.fog-panel').innerText({timeout:1000}).catch(()=> 'Fog Forecast panel did not open'));
      throw error;
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
