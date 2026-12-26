export interface Entry {
 title:string; authors:string; year:string; venue:string; doi:string; arxiv:string; abstract:string; tags:string[];
 collections:string[]; // NAMES, case-preserving
}
export interface ImportEntry extends Entry { attachment?:string; notes?:string[] }
export interface Paper extends Entry {
 resourceCount?:number;
 id:string; pages:number; hasPdf:boolean; starred:boolean; status:'unread'|'reading'|'read'; page:number;
 addedAt:string; openedAt:string; deletedAt:string; // empty if none
}
export interface Rect { x:number; y:number; w:number; h:number } // page fractions 0-1
export interface Note { id:string; paperId:string; page:number; text:string; comment:string; color:string; rects:Rect[]; createdAt:string }
export interface Collection { id:string; name:string; color:string }
export type Bookmark={project:string;paper:string;page:number;opened:string}
export interface Library { bookmarks?:Bookmark[];projects?:import('./lab/types').Project[]; papers:Paper[]; collections:Collection[]; settings:Record<string,string> }
export interface ImportResult { id:string; title:string; duplicate:boolean; warning?:string }
