"use client";
import {useState} from "react";
import {AdaptiveGlassButton, AdaptiveGlassDialog, AdaptiveGlassDialogContent, AdaptiveGlassDialogTitle, AdaptiveGlassDialogDescription} from "@/components/ui/AdaptiveGlass";

type List = {name:string; ids:string[]; group:boolean};
type Chat = {id:string; title:string; group:boolean};
const empty:List={name:"",ids:[],group:false};

export function ChatLists({user,chats,send,open,close}:{
  user:string; chats:Chat[]; send:(id:string,text:string)=>void; open:(id:string)=>void; close:()=>void;
}) {
  const key="chat-lists:v1:"+user;
  const [lists,setLists]=useState<List[]>(()=>{
    try {
      const data=JSON.parse(localStorage.getItem(key)||"[]");
      return Array.isArray(data)?data.filter(x=>typeof x?.name==="string" && typeof x.group==="boolean" && Array.isArray(x.ids)):[];
    } catch { return []; }
  });
  const [draft,set]=useState(empty);
  const [text,write]=useState("");
  const [review,confirm]=useState(false);
  const [notice,report]=useState("");
  const available=chats.filter(c=>c.group===draft.group);
  const selected=available.filter(c=>draft.ids.includes(c.id));
  const choose=(item:List)=>{set(item);write("");confirm(false);report("");};
  function save(remove=false){
    const name=draft.name.trim();
    const next=lists.filter(l=>l.name!==name);
    if(!remove)next.push({...draft,name,ids:selected.map(c=>c.id)});
    try{
      localStorage.setItem(key,JSON.stringify(next));
      setLists(next);
      if(remove) choose(empty);
      else set({...draft,name});
      report(remove?"List removed":"Saved on this device");
    }catch{report("Storage unavailable");}
  }
  return <AdaptiveGlassDialog open onOpenChange={v=>{if(!v)close();}}>
    <AdaptiveGlassDialogContent className="max-h-[82dvh] overflow-y-auto">
      <AdaptiveGlassDialogTitle>{review?"Review broadcast":"Chat lists"}</AdaptiveGlassDialogTitle>
      <AdaptiveGlassDialogDescription>{review?"Each recipient gets a separate direct message.":"Save broadcasts and group folders on this device."}</AdaptiveGlassDialogDescription>
      <div className="space-y-3 text-sm text-left">
        {review ? <>
          <p className="whitespace-pre-wrap break-words glass-panel rounded-xl p-3">{text}</p>
          {selected.map(c=><div key={c.id}>{c.title}</div>)}
          <button className="p-3" onClick={()=>confirm(false)}>Edit</button>
          <AdaptiveGlassButton disabled={!selected.length||selected.length!==draft.ids.length}
            onClick={()=>{confirm(false);selected.forEach(c=>send(c.id,text.trim()));write("");report(selected.length===1?"Queued for 1 chat":"Queued for "+selected.length+" chats");}}>Send separately</AdaptiveGlassButton>
        </> : <>
          <select aria-label="Saved list" className="glass-panel rounded-xl p-3 w-full" value={lists.findIndex(l=>l.name===draft.name.trim())}
            onChange={e=>choose(lists[Number(e.target.value)]||empty)}>
            <option value={-1}>New list</option>
            {lists.map((l,i)=><option key={l.name} value={i}>{l.name}</option>)}
          </select>
          <div className="flex gap-2">{["Broadcast","Group folder"].map((label,i)=>
            <button key={label} className="rounded-full px-3 py-2 aria-pressed:bg-purple-600 aria-pressed:text-white" aria-pressed={draft.group===!!i} onClick={()=>{if(draft.group!==!!i)choose({...empty,group:!!i});}}>{label}</button>)}</div>
          <input className="glass-panel rounded-xl w-full p-3" aria-label="List name" placeholder="List name" maxLength={50} value={draft.name} onChange={e=>{set({...draft,name:e.target.value});report("");}}/>
          <div className="glass-panel rounded-xl p-2 max-h-[24dvh] overflow-y-auto">
            {!available.length&&<p>No eligible chats yet</p>}
            {available.map(c=><div key={c.id} className="flex items-center">
              <label className="flex-1 py-3 break-all"><input type="checkbox" className="mx-2" checked={draft.ids.includes(c.id)}
                disabled={!draft.group&&selected.length>=10&&!draft.ids.includes(c.id)}
                onChange={e=>{report("");set({...draft,ids:e.target.checked?[...draft.ids,c.id]:draft.ids.filter(id=>id!==c.id)});}}/>{c.title}</label>
              {draft.group&&draft.ids.includes(c.id)&&<button className="p-3" onClick={()=>{close();open(c.id);}}>Open</button>}
            </div>)}
          </div>
          <button className="p-2 disabled:opacity-50" disabled={!draft.name.trim()||!selected.length} onClick={()=>save()}>{lists.some(l=>l.name===draft.name.trim())?"Replace saved list":"Save list"}</button>
          {lists.some(l=>l.name===draft.name.trim())&&<button className="p-2 text-red-500" onClick={()=>save(true)}>Remove list</button>}
          {!draft.group&&<>
            <textarea aria-label="Broadcast message" placeholder="Message up to 10 chats" className="glass-panel rounded-xl w-full p-3" maxLength={2000} value={text} onChange={e=>{write(e.target.value);report("");}}/>
            <AdaptiveGlassButton disabled={!text.trim()||!selected.length||selected.length>10} onClick={()=>{set({...draft,ids:selected.map(c=>c.id)});confirm(true);report("");}}>Review recipients</AdaptiveGlassButton>
          </>}
        </>}
        {notice&&<p role="status">{notice}</p>}
        <button className="block w-full p-2" onClick={close}>Done</button>
      </div>
    </AdaptiveGlassDialogContent>
  </AdaptiveGlassDialog>;
}
