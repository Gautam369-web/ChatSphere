"use client";
import {useState,useEffect,useRef,useCallback} from "react";
import {AdaptiveGlassButton,AdaptiveGlassDialog,AdaptiveGlassDialogTitle,AdaptiveGlassDialogDescription,AdaptiveGlassDialogContent} from "@/components/ui/AdaptiveGlass";

export function usePrivateChats(user:string, active:string|null, select:(id:string|null)=>void){
  const key="chatsphere:hidden:v1:"+user;
  const read=():string[]=>{
    try{
      const ids=JSON.parse(localStorage.getItem(key)??"[]");
      if(Array.isArray(ids)&&ids.every(x=>typeof x==="string"))return ids;
    }catch{}
    throw new Error("Device privacy settings unavailable");
  };
  const [ids,setIds]=useState<string[]>(()=>{try{return read();}catch{return [];}});
  const [unavailable,setUnavailable]=useState(()=>{try{read();return false;}catch{return true;}});
  const [allowed,allow]=useState("");
  const [request,ask]=useState<string|null>(null);
  const [verified,verify]=useState(false);
  const epoch=useRef(0);
  const close=useCallback(()=>{epoch.current++;ask(null);verify(false);},[]);
  const lock=useCallback(()=>{
    close();
    if(allowed)select(null);
    allow("");
  },[allowed,select,close]);
  useEffect(()=>{
    if(active!==allowed)allow("");
  },[active,allowed]);
  useEffect(()=>{
    const refresh=()=>{try{setIds(read());setUnavailable(false);}catch{setUnavailable(true);}};
    refresh();
    const hide=()=>{if(document.hidden)lock();};
    const sync=(e:StorageEvent)=>{if(e.key===key||!e.key){lock();refresh();}};
    document.addEventListener("visibilitychange",hide);
    window.addEventListener("pagehide",lock);
    window.addEventListener("storage",sync);
    const timer=allowed||verified?setTimeout(lock,120000):undefined;
    return ()=>{
      clearTimeout(timer);
      document.removeEventListener("visibilitychange",hide);
      window.removeEventListener("pagehide",lock);
      window.removeEventListener("storage",sync);
    };
  },[key,lock,verified,allowed]);
  function change(id:string,hide:boolean){
    const next=read().filter(x=>x!==id);
    if(hide)next.push(id);
    localStorage.setItem(key,JSON.stringify(next));
    setIds(next);
    if(active===id)select(null);
    lock();
  }
  return {unavailable,ids,allowed,request,ask,verified,verify,close,lock,change,epoch,
    enter(id:string){close();allow(id);select(id);}};
}

export function PrivateChats({gate,items,onEnter}:{gate:ReturnType<typeof usePrivateChats>;items:{id:string;title:string}[];onEnter:()=>void}){
  const [error,report]=useState("");
  const [busy,setBusy]=useState(false);
  const [pin,setPin]=useState("");
  const hiding=!!gate.request;
  return <AdaptiveGlassDialog open onOpenChange={v=>{if(!v)gate.close();}}>
    <AdaptiveGlassDialogContent className="max-h-[80dvh] overflow-y-auto">
      <AdaptiveGlassDialogTitle>{hiding?"Hide and lock chat":"Private chats"}</AdaptiveGlassDialogTitle>
      <AdaptiveGlassDialogDescription>
        {gate.verified?"Opening one chat grants up to two minutes. Leaving it or switching apps locks it again.":"Enter your account PIN online. This hides chats in this app on this device only. Notifications and calls may still appear. Clearing site data removes this lock."}
      </AdaptiveGlassDialogDescription>
      {gate.verified?<div className="space-y-2">
        {!items.length&&<p>No hidden chats. Use a chat’s options to hide it.</p>}
        {items.map(item=><div key={item.id} className="glass-panel flex items-center rounded-xl p-2">
          <button className="flex-1 text-left p-2 break-all" onClick={()=>{onEnter();gate.enter(item.id);}}>{item.title}</button>
          <button className="p-3 text-sm" onClick={()=>{try{gate.change(item.id,false);}catch{report("Could not update device storage.");}}}>Unhide</button>
        </div>)}
      </div>:<form className="space-y-3" onSubmit={async e=>{
        e.preventDefault();
        if(busy||pin.length!==4)return;
        const ticket=gate.epoch.current;
        setBusy(true);report("");setPin("");
        try{
          const r=await fetch("/api/auth/passcode",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"verify",passcode:pin})});
          const result=await r.json();
          if(ticket!==gate.epoch.current||document.hidden)return;
          if(!r.ok||result.success!==true){report(result.error||"PIN verification failed.");return;}
          if(gate.request)gate.change(gate.request,true);
          else gate.verify(true);
        }catch{report("Check your connection and device storage, then try again.");}
        finally{setBusy(false);}
      }}>
        <input aria-label="Private chat PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="4-digit PIN" className="glass-panel w-full p-3 rounded-xl text-center tracking-widest" value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,""))}/>
        <AdaptiveGlassButton type="submit" disabled={busy||pin.length!==4}>{busy?"Checking…":hiding?"Hide chat":"Unlock private chats"}</AdaptiveGlassButton>
      </form>}
      {error&&<p role="alert" className="text-sm">{error}</p>}
      <button className="p-3" onClick={gate.close}>Close</button>
    </AdaptiveGlassDialogContent>
  </AdaptiveGlassDialog>;
}
