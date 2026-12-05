export function createWindyTileReader({fetchImageBlob,extractTileHeader,decodeImage=blob=>createImageBitmap(blob),readPixels}) {
  const cache=new Map();
  return {
    async get(url,signal) {
      let pending=cache.get(url);
      if(!pending) {
        pending=(async()=>{
          const response=await fetchImageBlob(url,signal);
          const blob=response instanceof Blob?response:response?.valid?response.blob:null;
          if(!blob)throw Error('Windy forecast tile unavailable');
          let original,image;
          try {
            original=await decodeImage(blob);
            const decoded=await extractTileHeader(original);image=decoded.image;
            let pixels;
            if(readPixels)pixels=await readPixels(image);
            else {
              const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(image.width,image.height):document.createElement('canvas');
              canvas.width=image.width;canvas.height=image.height;
              const ctx=canvas.getContext('2d',{willReadFrequently:true});
              if(!ctx)throw Error('Tile decoder unavailable');
              ctx.drawImage(image,0,0);
              pixels=ctx.getImageData(0,0,image.width,image.height).data;
            }
            return {valid:true,width:image.width,height:image.height,pixels,header:decoded.header};
          } finally {image?.close();original?.close();}
        })();
        cache.set(url,pending);
        pending.catch(()=>{if(cache.get(url)===pending)cache.delete(url);});
      }else{cache.delete(url);cache.set(url,pending);}
      while(cache.size>24)cache.delete(cache.keys().next().value);
      return {value:await pending};
    },
    free(){},
    destroy(){cache.clear();}
  };
}

export function channelAt(tile, params, point, channel) {
  if (!tile?.valid || tile.width < 2 || tile.height < 2) return NaN;
  const { pixels, width, height, header } = tile;
  const x = Math.max(0, Math.min(width - 1 - 1e-7, point.x * width));
  const y = Math.max(0, Math.min(height - 1 - 1e-7, point.y * height));
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const start = (iy * width + ix) * 4;
  const positions = [start, start + 4, start + width * 4, start + width * 4 + 4];
  const red = channel === 'R';
  const offset = red ? 0 : 1;
  const min = red ? header.decoderRmin : header.decoderGmin;
  const step = red ? header.decoderRstep : header.decoderGstep;
  const transform = red ? params.transformR : params.transformG;
  let sum = 0;
  const weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  for (let i = 0; i < positions.length; i++) {
    const at = positions[i];
    if (params.JPGtransparency && pixels[at + 2] >= 192 || params.PNGtransparency && !pixels[at + 3]) return NaN;
    const value = min + pixels[at + offset] * step;
    sum += weights[i] * (transform ? transform(value) : value);
  }
  return sum;
}
