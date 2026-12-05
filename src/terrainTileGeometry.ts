export function mercatorY(lat:number){return Math.log(Math.tan(Math.PI/4+Math.max(-85,Math.min(85,lat))*Math.PI/360));}
export function tilePosition(lat:number,lon:number,z:number){const n=2**z;return{x:(lon+180)/360*n,y:(1-mercatorY(lat)/Math.PI)/2*n};}
export function tileLocation(x:number,y:number,z:number){const n=2**z;return{lat:Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI,lon:x/n*360-180};}
export function visibleRasterTiles(b:{south:number;north:number;west:number;east:number},z:number){
  const a=tilePosition(b.north,b.west,z),c=tilePosition(b.south,b.east,z),n=2**z;
  const out:{x:number;y:number;z:number}[]=[];
  for(let y=Math.max(0,Math.floor(a.y));y<Math.min(n,Math.ceil(c.y));y++)for(let x=Math.floor(a.x);x<Math.ceil(c.x);x++)out.push({x,y,z});
  return out;
}

