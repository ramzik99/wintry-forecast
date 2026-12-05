import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

await mkdir('test-output', { recursive: true });
const url = 'data:text/javascript;base64,' + (await readFile('dist/plugin.js')).toString('base64');
const browser = await chromium.launch({headless:true, args:['--enable-unsafe-swiftshader', '--use-angle=swiftshader']});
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
        const params = await Promise.all(['temp','dewpoint','wind'].map(async overlay => {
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
      await page.waitForFunction(() => document.querySelector('[data-testid="fog-map-ready"]') || document.querySelector('.fog-panel .warning'), null, {timeout:45_000});
      assert.equal(await page.getByTestId('fog-map-ready').count(),1,await page.locator('.fog-panel').innerText());
      const canvas = page.locator('canvas[data-fog-forecast-map]');
      assert.ok(await canvas.isVisible());
      assert.ok(Number(await canvas.getAttribute('data-wind-samples')) > 0, 'ECMWF map data must include wind samples');
      const key = await page.locator('.fog-key').evaluate(el => ({
        background: getComputedStyle(el).backgroundColor,
        label: getComputedStyle(el.querySelector('span')).color,
        position: getComputedStyle(el).position,
      }));
      assert.deepEqual(key, { background:'rgba(0, 0, 0, 0)', label:'rgb(219, 233, 250)', position:'static' });
      await page.evaluate(()=>window.fogHost.svelteApp.onopen({lat:52.08,lon:5.14}));
      await page.getByTestId('fog-point-ready').waitFor({timeout:30_000});
      const panel = page.getByRole('region',{name:'Fog Forecast'});
      const comparison = panel.getByRole('table',{name:'Raw and terrain-adjusted point forecast'});
      assert.deepEqual(await comparison.getByRole('columnheader').allTextContents(), ['Field','Raw model','Terrain-adjusted']);
      for (const field of ['Temperature','Dew point','T − Td','Fog likelihood']) {
        const cells = comparison.getByRole('row').filter({has:page.getByRole('rowheader',{name:field,exact:true})}).getByRole('cell');
        assert.equal(await cells.count(),2);
        assert.notEqual(await cells.first().innerText(),'—');
        const diagnosis = await panel.getByTestId('fog-terrain-point').innerText();
        if (diagnosis.includes('similar')) assert.equal(await cells.nth(1).innerText(),await cells.first().innerText());
        if (diagnosis.includes('Model-surface')) assert.equal(await cells.nth(1).innerText(),'—');
      }
      assert.equal(await panel.getByRole('checkbox').count(),0);
      await panel.getByTestId('fog-terrain-point').waitFor();
      await panel.getByText('Next 24 hours',{exact:true}).click();
      const forecastRows = panel.locator('.table-wrap tbody tr');
      assert.ok(await forecastRows.count()>1);
      await forecastRows.nth(1).getByRole('button').click();
      await page.waitForFunction(() => !document.querySelector('.map-status') && document.querySelector('[data-testid="fog-map-ready"]'), null, {timeout:35_000});
      await panel.getByRole('button',{name:'Refresh',exact:true}).click();
      await page.getByTestId('fog-map-ready').waitFor({timeout:35_000});
      await page.getByTestId('fog-point-ready').waitFor({timeout:30_000});
      await panel.getByRole('button',{name:'Minimize Fog Forecast'}).click();
      assert.equal(await panel.count(),0);
      assert.ok(await canvas.isVisible(), 'Map shading remains visible with the panel minimized');
      await page.getByRole('button',{name:'Fog Forecast',exact:true}).click();
      await panel.waitFor();
      if (!mobile) {
        await page.evaluate(()=>W.map.map.setView([46.56,12.10],9,{animate:false}));
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-fog-forecast-map]');
          return el && !el.hidden && (Number(el.dataset.terrainAdjusted) > 0 || document.querySelector('.fog-panel .warning'));
        }, null, {timeout:35_000});
        assert.ok(Number(await canvas.getAttribute('data-terrain-adjusted')) > 0, await panel.innerText());
      }
      await page.screenshot({path:'test-output/fog-'+device+'.png'});
      console.log(device + ' automatic shading, terrain, point forecast, and compact controls verified.');
    } catch (error) {
      await page.screenshot({path:'test-output/fog-'+device+'-failure.png'}).catch(()=>{});
      console.log(await page.locator('.fog-panel').innerText({timeout:1000}).catch(()=> 'Fog Forecast panel did not open'));
      throw error;
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
