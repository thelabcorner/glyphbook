import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

interface FavoriteRow { cp: number; addedAt: number }
interface FavoriteApi { cps: number[]; ready: boolean; error: string | null; has: (cp:number)=>boolean; toggle: (cp:number)=>void; setMany: (cps:readonly number[],favorite:boolean)=>void }
const Context = createContext<FavoriteApi | null>(null);
const DB_NAME = "glyphbook-local";
const DB_VERSION = 1;
const STORE = "favorites";
let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (database) return database;
  database = new Promise<IDBDatabase>((resolve,reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is unavailable in this browser context.")); return; }
    const request=indexedDB.open(DB_NAME,DB_VERSION);
    let settled=false;
    request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:"cp"});};
    request.onsuccess=()=>{const db=request.result;if(settled){db.close();return;}settled=true;db.onversionchange=()=>db.close();resolve(db);};
    request.onerror=()=>{if(settled)return;settled=true;reject(request.error ?? new Error("Could not open the favorites database."));};
    request.onblocked=()=>{if(settled)return;settled=true;reject(new Error("The favorites database is blocked by another open Glyphbook tab. Close older tabs and reload."));};
  }).catch(error=>{database=undefined;throw error;});
  return database;
}

async function readRows() {
  const db=await openDatabase();
  return await new Promise<FavoriteRow[]>((resolve,reject)=>{
    const tx=db.transaction(STORE,"readonly");const request=tx.objectStore(STORE).getAll();
    request.onsuccess=()=>resolve((request.result as FavoriteRow[]).sort((a,b)=>b.addedAt-a.addedAt||a.cp-b.cp));
    request.onerror=()=>reject(request.error ?? new Error("Could not read saved favorites."));
    tx.onabort=()=>reject(tx.error ?? new Error("Could not read saved favorites."));
  });
}

async function writeRows(cps:readonly number[],favorite:boolean) {
  const db=await openDatabase();
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE,"readwrite");const store=tx.objectStore(STORE);
    const addedAt=Date.now();
    for(const cp of cps){if(favorite)store.put({cp,addedAt} satisfies FavoriteRow);else store.delete(cp);}
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error ?? new Error("Could not save this favorite."));tx.onabort=()=>reject(tx.error ?? new Error("Could not save this favorite."));
  });
}

export function FavoritesProvider({children}:{children:ReactNode}) {
  const [cps,setCps]=useState<number[]>([]);const [ready,setReady]=useState(false);const [error,setError]=useState<string|null>(null);
  const cpsRef=useRef<number[]>([]);const writeQueue=useRef<Promise<void>>(Promise.resolve());const channel=useRef<BroadcastChannel|null>(null);
  const refresh=useCallback(async()=>{try{const rows=await readRows();const next=rows.map(row=>row.cp);cpsRef.current=next;setCps(next);setError(null);setReady(true);}catch(e){setError(e instanceof Error?e.message:String(e));setReady(true);}},[]);
  useEffect(()=>{void refresh();if(typeof BroadcastChannel!=="undefined"){const bc=new BroadcastChannel("glyphbook-favorites");channel.current=bc;bc.onmessage=()=>{void refresh();};}return()=>{channel.current?.close();channel.current=null;};},[refresh]);
  const lookup=useMemo(()=>new Set(cps),[cps]);
  const has=useCallback((cp:number)=>lookup.has(cp),[lookup]);
  const setMany=useCallback((values:readonly number[],favorite:boolean)=>{
    if(!ready)return;
    const unique=[...new Set(values)];const current=cpsRef.current;const currentSet=new Set(current);
    const changed=unique.filter(cp=>favorite?!currentSet.has(cp):currentSet.has(cp));
    if(!changed.length)return;
    const changedSet=new Set(changed);const next=favorite?[...changed,...current]:current.filter(cp=>!changedSet.has(cp));
    cpsRef.current=next;setCps(next);
    writeQueue.current=writeQueue.current.catch(()=>undefined).then(()=>writeRows(changed,favorite)).then(()=>{setError(null);channel.current?.postMessage({type:"changed"});}).catch(e=>setError(e instanceof Error?e.message:String(e)));
  },[ready]);
  const toggle=useCallback((cp:number)=>setMany([cp],!cpsRef.current.includes(cp)),[setMany]);
  const value=useMemo(()=>({cps,ready,error,has,toggle,setMany}),[cps,ready,error,has,toggle,setMany]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useFavorites(){const value=useContext(Context);if(!value)throw new Error("useFavorites must be used inside FavoritesProvider");return value;}
