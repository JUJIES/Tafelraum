import { t } from "./i18n";
import { memo, useRef } from "react";
import type { LessonClass, LessonSubject, LessonSeries } from "./lesson-catalog";

export type Hints = {className?:string;subjectName?:string;seriesName?:string};
export type ImportContext = {classes:LessonClass[];activeClassId:string;activeLessonId:string;subjectId?:string;seriesId?:string};
type Entry = {id:string;label:string};
type Choice = {id?:string;label:string};
export type Destination = {lessonClass:Choice;subject:Choice;series:Choice};

const key=(name:string)=>name.trim().normalize("NFC").toLocaleLowerCase("de-DE");
const existing=({id,label}:Entry)=>({id,label});
function suggest(items:Entry[],name?:string,fallback?:Entry):Choice {
  if (!name) {
    const current=fallback ?? items[0];
    return current ? existing(current) : {label:""};
  }
  const wanted=key(name);
  const matches=items.filter(item=>key(item.label)===wanted);
  if (matches.length>1) return {id:"",label:""};
  return matches.length ? existing(matches[0]) : {label:name};
}

export function initialDestination(context:ImportContext,hints:Hints):Destination {
  const {classes,activeClassId,activeLessonId,subjectId,seriesId}=context;
  const active=classes.find(c=>c.id===activeClassId);
  const preferred=active?.subjects.find(s=>s.series.some(r=>seriesId ? r.id===seriesId : r.lessons.some(l=>l.id===activeLessonId)));
  const unit=preferred?.series.find(r=>seriesId ? r.id===seriesId : r.lessons.some(l=>l.id===activeLessonId));
  if(seriesId && active && preferred && unit)
    return {lessonClass:existing(active),subject:existing(preferred),series:existing(unit)};
  const lessonClass=suggest(classes,undefined,active);
  const subjects=classes.find(c=>c.id===lessonClass.id)?.subjects ?? [];
  const fixed=subjects.find(s=>s.id===subjectId);
  const subject=fixed ? existing(fixed) : suggest(subjects,hints.subjectName,subjects.find(s=>s.id===preferred?.id));
  const units=subjects.find(s=>s.id===subject.id)?.series ?? [];
  return {lessonClass,subject,series:suggest(units,hints.seriesName,units.find(r=>r.id===unit?.id))};
}

export function destinationLists(classes:LessonClass[],value:Destination) {
  const subjects=classes.find(c=>c.id===value.lessonClass.id)?.subjects ?? [];
  const units=subjects.find(s=>s.id===value.subject.id)?.series ?? [];
  return {lessonClass:classes,subject:subjects,series:units};
}

export function suggestedTitle(classes:LessonClass[],value:Destination,title:string) {
  const unit=destinationLists(classes,value).series.find(r=>r.id===value.series.id);
  const used=new Set(unit?.lessons.map(l=>key(l.title)));
  let name=title;
  for(let n=2;used.has(key(name));n++) name=title.slice(0,68)+" ("+n+")";
  return name;
}

const levels=["lessonClass","subject","series"] as const;
export function duplicateName(items:Entry[],value:Choice) {
  return value.id===undefined && items.some(item=>key(item.label)===key(value.label));
}
export function readyToImport(classes:LessonClass[],value:Destination) {
  const lists=destinationLists(classes,value);
  return levels.every(k=>value[k].label.trim() && !duplicateName(lists[k],value[k]));
}

// Number ambiguous names in archive order. Group once per list, including
// when a file is dropped into a subject with hundreds of units.
const DestinationOptions=memo(function DestinationOptions({items}:{
  items:(LessonClass|LessonSubject|LessonSeries)[];
}) {
  const groups=new Map<string,number[]>();
  const labels=items.map(item=>item.label);
  items.forEach((item,index)=>{
    const name=key(item.label);
    const group=groups.get(name);
    if(group) group.push(index);
    else groups.set(name,[index]);
  });
  for (const group of groups.values()) {
    if(group.length<2) continue;
    group.forEach((index,position)=>{
      const item=items[index];
      const sample="lessons" in item ? item.lessons[0]?.title :
        "series" in item ? item.series[0]?.label : item.subjects[0]?.label;
      labels[index]=[item.label,"("+(position+1)+")",sample].filter(Boolean).join(" ");
    });
  }
  return items.map((item,index)=><option key={item.id} value={item.id}>{labels[index]}</option>);
});

export function LessonImportDestination({classes,value,change,disabled}:{
  classes:LessonClass[];value:Destination;change(next:Destination):void;disabled:boolean;
}) {
  const lists=destinationLists(classes,value);
  const focusNew=useRef<string>("");
  const labels={lessonClass:t("Klasse / Kurs"),subject:t("Fach"),series:t("Reihe")};
  function update(level:typeof levels[number],choice:Choice) {
    const next={...value,[level]:choice};
    if(choice.id!==value[level].id) {
      if(level==="lessonClass") next.subject=suggest(destinationLists(classes,next).subject,value.subject.label);
      if(level!=="series") next.series=suggest(destinationLists(classes,next).series,value.series.label);
    }
    change(next);
  }
  return <fieldset className="import-destination" disabled={disabled}>
    <legend>{t("Speichern in")}</legend>
    {levels.map(level=>{
      const choice=value[level],items=lists[level],label=labels[level];
      const fresh=choice.id===undefined;
      const duplicate=duplicateName(items,choice);
      return <div key={level} className="import-level">
        <label htmlFor={"destination-"+level}>{label}</label>
        <div>
          {items.length>0 ? <select id={"destination-"+level} value={choice.id ?? "+new"}
            onChange={event=>{
              const selected=items.find(item=>item.id===event.target.value);
              if(!selected) focusNew.current=level;
              update(level,selected ? existing(selected) : {label:""});
            }}>
            {choice.id==="" && <option value="" disabled>{t("Bitte auswählen")}</option>}
            <DestinationOptions items={items}/>
            <option value="+new">{fresh ? t("Neu") : t("＋ Neu anlegen")}</option>
          </select> : <span>{t("Neu")}</span>}
          {fresh && <input ref={node=>{
            if(node && focusNew.current===level) { focusNew.current=""; node.focus(); }
          }} type="text" aria-label={t("{0} anlegen",label)} placeholder={label}
            id={items.length ? undefined : "destination-"+level}
            maxLength={level==="lessonClass" ? 100 : 80} value={choice.label} aria-invalid={duplicate}
            onChange={event=>update(level,{label:event.target.value})}/>}
        </div>
        {duplicate && <small role="alert">{t("Name bereits vorhanden. Bitte oben auswählen.")}</small>}
      </div>;
    })}
  </fieldset>;
}
