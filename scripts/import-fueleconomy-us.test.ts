import { expect, test } from "vitest";
import { parseCsv, buildSourceCatalog, bodyDerivativeRows, loadBodyDerivatives, loadBodyFamilies, type DerivativeObservation } from "./import-fueleconomy-us";
test("bulk CSV handles quoted commas, newlines, escaped quotes and rejects broken feeds",()=>{
  const rows=parseCsv('id,make,model,year,VClass\r\n1,Test,"Car, \"\"S\"\"\nLong",2025,Small Cars\r\n');
  expect(rows[0].model).toBe('Car, "S"\nLong');
  expect(()=>parseCsv('id,make\n1,Test')).toThrow(/Missing EPA/);
  expect(()=>parseCsv('id,make,model,year,VClass\n1,Test,"')).toThrow(/Unterminated/);
});
test("configuration deduplication retains EV and body distinctions",()=>{
  const base={id:"1",make:"Test",model:"Car",year:"2025",VClass:"Small Cars"};
  const result=buildSourceCatalog([base,{...base,id:"2"},{...base,id:"3",model:"Car EV"},{...base,id:"4",model:"Car Convertible"}],"2026-09-24");
  expect(result.models).toHaveLength(3);expect(result.modelNames).toEqual(["Car","Car Convertible","Car EV"]);
  expect(()=>buildSourceCatalog([{...base,VClass:"New Unmapped Category"}],"2026-09-24")).toThrow(/Unmapped/);
});
test("reviewed AMG separator mapping does not erase distinct bodies",()=>{
  const row={id:"1",make:"Mercedes-Benz",model:"AMG G63",year:"2025",VClass:"Standard Sport Utility Vehicle 4WD"};
  const result=buildSourceCatalog([row,{...row,id:"2",model:"AMG G63 Coupe"}],"2026-09-24");
  expect(result.modelNames).toEqual(["AMG G 63","AMG G63 Coupe"]);
});
test("reviewed body derivatives publish exact EPA estate names only, in every model year",()=>{
  const row={id:"1",make:"Cadillac",model:"CTS Wagon",year:"2010",VClass:"Small Station Wagons"};
  const rows=[row,{...row,id:"2",model:"CTS Wagon AWD",year:"2014"},{...row,id:"3",model:"CTS",VClass:"Midsize Cars"},{...row,id:"4",model:"CTS Wagonette"}];
  const observations:DerivativeObservation[]=[];
  const out=bodyDerivativeRows(rows,[{make:"Cadillac",model:"CTS Wagon",bodyStyle:"Estate",epaModels:["CTS Wagon","CTS Wagon AWD"]}],observations);
  expect(out.map(r=>[r.id,r.model,r.year])).toEqual([["1","CTS Wagon","2010"],["2","CTS Wagon","2014"]]);
  expect(observations).toEqual([{make:"Cadillac",model:"CTS Wagon",years:[2010,2014],epaIds:["1","2"]}]);
  const catalog=buildSourceCatalog(out,"2026-10-23");
  expect(catalog.modelNames).toEqual(["CTS Wagon"]);expect(catalog.models.map(m=>m[0])).toEqual([2010,2014]);
  expect(()=>bodyDerivativeRows(rows,[{make:"Cadillac",model:"Missing",bodyStyle:"Estate",epaModels:["Nope"]}])).toThrow(/matched no/);
});
test("reviewed body derivative mappings never map mixed-body EPA names",()=>{
  const names=loadBodyDerivatives().flatMap(d=>d.epaModels);
  expect(names.some(n=>/Impreza|Outback/.test(n))).toBe(false);
  for(const d of loadBodyDerivatives()) expect(["Estate","Convertible"]).toContain(d.bodyStyle);
});
test("reviewed convertible derivatives publish each exact EPA convertible name under that same name",()=>{
  const convertibles=loadBodyDerivatives().filter(d=>d.bodyStyle==="Convertible");
  expect(convertibles.length).toBeGreaterThan(0);
  for(const d of convertibles){expect(d.epaModels).toEqual([d.model]);expect(d.model).toMatch(/ Convertible$/);}
  const rows=[{id:"1",make:"BMW",model:"230i Convertible",year:"2019",VClass:"Subcompact Cars"},{id:"2",make:"BMW",model:"230i xDrive Convertible",year:"2019",VClass:"Subcompact Cars"},{id:"3",make:"BMW",model:"230i Coupe",year:"2019",VClass:"Subcompact Cars"}];
  const out=bodyDerivativeRows(rows,[{make:"BMW",model:"230i Convertible",bodyStyle:"Convertible",epaModels:["230i Convertible"]}]);
  expect(out.map(r=>[r.id,r.model])).toEqual([["1","230i Convertible"]]);
});
test("reviewed body families map only EPA names that carry the family's body word, each name to one family",()=>{
  const families=loadBodyFamilies();
  expect(families.length).toBeGreaterThan(0);
  const word:Record<string,RegExp>={Coupe:/coupe\)?( competition| xdrive| m performance)?$/i,Convertible:/(convertible\)?( competition| xdrive)?|roadster( lp740-4)?|spyder( 2wd| rwd)?|crosscabriolet| cabriolet)$/i,"Gran Coupe":/ gran coupe$/i,"Gran Turismo":/ gran turismo$/i,Estate:/( sports? wagon( xdrive)?| st| sport turismo| cross turismo)$/i,Electric:/ electric$/i,Hatchback:/ 5dr( sport)?$/i};
  const seen=new Map<string,string>();
  const derivativeModels=new Set(loadBodyDerivatives().map(d=>`${d.make}\u0000${d.model}`));
  for(const f of families){
    expect(Object.keys(word),f.model).toContain(f.bodyStyle);
    expect(f.model,f.model).not.toBe(f.baseModel);
    expect(f.model.startsWith(f.baseModel),f.model).toBe(true);
    expect(derivativeModels.has(`${f.make}\u0000${f.model}`),f.model).toBe(false);
    expect(f.epaModels.length,f.model).toBeGreaterThan(0);
    for(const name of f.epaModels){
      expect(name,`${f.model}: ${name}`).toMatch(word[f.bodyStyle]);
      if(f.bodyStyle==="Coupe") expect(name,`${f.model}: ${name}`).not.toMatch(/gran coupe|4dr/i);
      const key=`${f.make}\u0000${name}`;
      expect(seen.get(key),`${name} is in two families`).toBeUndefined();seen.set(key,f.model);
    }
  }
});
test("a body family publishes one model in the years its EPA names appear and never the base nameplate",()=>{
  const row={id:"1",make:"Mercedes-Benz",model:"AMG GLE53 4matic Plus Coupe",year:"2022",VClass:"Standard Sport Utility Vehicle 4WD"};
  const rows=[row,{...row,id:"2",model:"GLE450 4matic (coupe)",year:"2025"},{...row,id:"3",model:"GLE350 4matic",year:"2020"},{...row,id:"4",model:"AMG GLC43 4matic Coupe",year:"2020"}];
  const family=loadBodyFamilies().filter(f=>f.make==="Mercedes-Benz"&&f.model==="GLE Coupe");
  expect(family).toHaveLength(1);
  const observations:DerivativeObservation[]=[];
  const out=bodyDerivativeRows(rows,family,observations);
  expect(out.map(r=>[r.id,r.model,r.year])).toEqual([["1","GLE Coupe","2022"],["2","GLE Coupe","2025"]]);
  expect(observations[0].years).toEqual([2022,2025]);
  const catalog=buildSourceCatalog(out,"2026-12-07");
  expect(catalog.modelNames).toEqual(["GLE Coupe"]);expect(catalog.models.map(m=>[m[0],m[4]])).toEqual([[2022,7],[2025,7]]);
});
test("a family whose name an earlier release published keeps that model ID in every year",()=>{
  const family=loadBodyFamilies().filter(f=>f.make==="BMW"&&f.model==="4 Series Gran Coupe");
  expect(family[0].modelId).toBe(2889216836);
  const row={id:"1",make:"BMW",model:"430i Gran Coupe",year:"2018",VClass:"Compact Cars"};
  const catalog=buildSourceCatalog(bodyDerivativeRows([row,{...row,id:"2",year:"2024"}],family),"2026-12-07");
  expect(catalog.models.map(m=>[m[0],m[2]])).toEqual([[2018,2889216836],[2024,2889216836]]);
  expect(loadBodyFamilies().filter(f=>f.modelId!==undefined).map(f=>f.model).sort()).toEqual(["4 Series Convertible","4 Series Coupe","4 Series Gran Coupe","Civic Hatchback"]);
});
