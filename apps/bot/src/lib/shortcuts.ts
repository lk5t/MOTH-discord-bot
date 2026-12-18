const ids = new Map<string,Map<string,string>>();
export function saveCommands(scope:string, data:unknown) {
  if (!Array.isArray(data)) return;
  ids.set(scope,new Map(data.filter(c=>c.type===1).map(c=>[c.name,c.id])));
}
export function shortcuts(guild:string, body:string) {
  const commands = ids.get(guild) ?? ids.get("global");
  return body.replace(/`\/([\w-]+)( [\w-]+)?`/g,(source,name,sub)=>{
    const id = commands?.get(name);
    return id ? `</${name}${sub??""}:${id}>` : source;
  });
}
