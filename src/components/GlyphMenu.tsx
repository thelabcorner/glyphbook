import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Copy, Hash, Braces, Plus, Star } from "lucide-react";
import { Check, ListChecks } from "lucide-react";
export type GlyphMenuAction = "char" | "code" | "escape" | "add" | "favorite" | "select-all" | "clear-selection";
export function GlyphMenu({x,y,selectionCount,favoriteCount,resultCount,favoritesReady,onAction,onClose}: {x:number;y:number;selectionCount:number;favoriteCount:number;resultCount:number;favoritesReady:boolean;onAction:(action:GlyphMenuAction)=>void;onClose:()=>void}) {
 const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{const el=ref.current;if(!el)return;const r=el.getBoundingClientRect();el.style.left=`${Math.max(4,Math.min(x,innerWidth-r.width-4))}px`;el.style.top=`${Math.max(4,Math.min(y,innerHeight-r.height-4))}px`;el.querySelector('button')?.focus();},[x,y]);
 useEffect(()=>{const close=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))onClose();};window.addEventListener('pointerdown',close);return()=>window.removeEventListener('pointerdown',close)},[onClose]);
 const count=Math.max(1,selectionCount);const many=selectionCount>1;
 const items:[GlyphMenuAction,string,string,typeof Copy,boolean?][]=[
  ['char',many?`Copy ${count} characters`:'Copy character','C',Copy],
  ['code',many?`Copy ${count} code points`:'Copy code point','U',Hash],
  ['escape',many?`Copy ${count} escapes`:'Copy Unicode escape','E',Braces],
  ['add',many?`Add ${count} to string`:'Add to string','A',Plus],
  ['favorite',favoriteCount===count?`Remove ${count===1?'from favorites':`${count} from favorites`}`:`Add ${count===1?'to favorites':`${count} to favorites`}`,'F',Star,!favoritesReady],
 ];
 if(selectionCount<resultCount)items.push(['select-all',`Select all ${resultCount.toLocaleString()} results`,'Ctrl+A',ListChecks]);
 if(many)items.push(['clear-selection','Select focused glyph','Esc',Check]);
 return createPortal(<div ref={ref} role="menu" aria-label={many?`${count} selected character actions`:'Character actions'} className="glyph-menu" style={{left:x,top:y}} onKeyDown={e=>{const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button')??[]);const i=buttons.indexOf(document.activeElement as HTMLButtonElement);if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();onClose();}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const n=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[n]?.focus();}}}><div className="glyph-menu-heading">{many?`${count.toLocaleString()} glyphs selected`:'Glyph actions'}</div>{items.map(([id,label,key,Icon,disabled])=><button role="menuitem" key={id} disabled={disabled} onClick={()=>{onAction(id);onClose();}}><Icon className={id==='favorite'&&favoriteCount>0?'text-foreground':''} fill={id==='favorite'&&favoriteCount===count?'currentColor':'none'}/><span>{label}</span><kbd>{key}</kbd></button>)}</div>,document.body);
}
