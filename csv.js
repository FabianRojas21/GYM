(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root) root.SobrecargaCsv=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';

  var KG_PER_LB=0.45359237;
  var LYFTA_SET_TYPES={
    NORMAL_SET:{type:'normal'},
    WARMUP_SET:{type:'warmup'},
    BACK_OFF_SET:{type:'backoff'},
    DROP_SET:{type:'dropset'},
    LEFT_SET:{type:'normal',side:'left'},
    RIGHT_SET:{type:'normal',side:'right'},
    FAILURE_SET:{type:'normal',approximation:true},
    PARTIAL_REPS_SET:{type:'normal',approximation:true}
  };
  var LYFTA_EXPORT_TYPES={
    normal:'NORMAL_SET',
    warmup:'WARMUP_SET',
    backoff:'BACK_OFF_SET',
    dropset:'DROP_SET',
    restpause:'NORMAL_SET',
    topset:'NORMAL_SET'
  };
  function parse(text,maxDataRows){
    text=String(text||'').replace(/^\ufeff/,'');
    var rows=[],row=[],value='',quoted=false;
    maxDataRows=Number.isInteger(maxDataRows)&&maxDataRows>0?maxDataRows:null;
    var pushRow=function(){
      if(row.some(function(cell){return cell!=='';})){
        rows.push(row);
        if(maxDataRows!==null&&rows.length>maxDataRows+1)throw new Error('El CSV supera el límite de filas permitido');
      }
      row=[];value='';
    };
    for(var i=0;i<text.length;i++){
      var c=text[i];
      if(c==='"'){
        if(quoted&&text[i+1]==='"'){value+='"';i++;}
        else quoted=!quoted;
      }else if(c===','&&!quoted){
        row.push(value);value='';
      }else if((c==='\n'||c==='\r')&&!quoted){
        if(c==='\r'&&text[i+1]==='\n')i++;
        row.push(value);pushRow();
      }else value+=c;
    }
    if(quoted)throw new Error('CSV con comillas sin cerrar');
    row.push(value);pushRow();
    if(!rows.length)return [];
    var headers=rows.shift().map(function(header){return header.trim().toLowerCase();});
    return rows.map(function(values){
      var record=Object.create(null);
      headers.forEach(function(header,index){if(header)record[header]=values[index]===undefined?'':values[index];});
      return record;
    });
  }
  function number(value){
    if(value===null||value===undefined||String(value).trim()==='')return null;
    var raw=String(value).trim();
    if(!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(raw))return null;
    var result=Number(raw.replace(',','.'));
    return Number.isFinite(result)?result:null;
  }
  function parseLyftaDate(value){
    var match=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(value||'').trim());
    if(!match)return null;
    var parts=match.slice(1).map(Number);
    var date=new Date(parts[0],parts[1]-1,parts[2],parts[3],parts[4],parts[5],0);
    if(date.getFullYear()!==parts[0]||date.getMonth()!==parts[1]-1||date.getDate()!==parts[2]||
      date.getHours()!==parts[3]||date.getMinutes()!==parts[4]||date.getSeconds()!==parts[5])return null;
    return date;
  }
  function durationMs(value){
    var match=/^(\d+):([0-5]\d):([0-5]\d)$/.exec(String(value||'').trim());
    if(!match)return null;
    return ((Number(match[1])*60+Number(match[2]))*60+Number(match[3]))*1000;
  }
  function parseLyfta(text,weightUnit,maxDataRows){
    if(weightUnit!=='kg'&&weightUnit!=='lb')throw new Error('Unidad de peso no válida');
    var records=parse(text,maxDataRows);
    if(!records.length)throw new Error('El CSV no contiene filas');
    var required=['title','date','duration','exercise','weight','reps','set type'];
    if(required.some(function(header){return !Object.prototype.hasOwnProperty.call(records[0],header);}))
      throw new Error('El archivo no tiene las columnas esperadas de Lyfta');
    var sessionsByKey=Object.create(null),sessions=[],skippedRows=0,unmappedTypes=Object.create(null),approximatedTypes=Object.create(null),setCount=0;
    records.forEach(function(record){
      var title=String(record.title||'').trim(),dateText=String(record.date||'').trim();
      var exerciseName=String(record.exercise||'').trim(),date=parseLyftaDate(dateText);
      var reps=number(record.reps),weight=String(record.weight||'').trim()===''?0:number(record.weight);
      if(!title||!exerciseName||!date||weight===null||reps===null||weight<0||reps<=0||reps>500){
        skippedRows++;return;
      }
      if(weightUnit==='lb')weight*=KG_PER_LB;
      if(weight>1000){skippedRows++;return;}
      var lyftaType=String(record['set type']||'').trim().toUpperCase();
      var setType=LYFTA_SET_TYPES[lyftaType];
      if(!setType){unmappedTypes[lyftaType||'(vacío)']=(unmappedTypes[lyftaType||'(vacío)']||0)+1;setType={type:'normal'};}
      if(setType.approximation)approximatedTypes[lyftaType]=(approximatedTypes[lyftaType]||0)+1;
      var key=JSON.stringify([title,dateText]);
      var session=sessionsByKey[key];
      if(!session){
        var parsedDuration=durationMs(record.duration);
        session={title:title,date:dateText.slice(0,10),startedAt:date.getTime(),
          durationMs:parsedDuration===null?0:parsedDuration,entries:[],entryByName:Object.create(null)};
        sessionsByKey[key]=session;sessions.push(session);
      }
      var normalizedName=exerciseName.toLocaleLowerCase();
      var entry=session.entryByName[normalizedName];
      if(!entry){
        entry={name:exerciseName,sets:[],unilateral:false,sideCounts:{left:0,right:0}};
        session.entryByName[normalizedName]=entry;session.entries.push(entry);
      }
      var set={w:Math.round(weight*10000)/10000,r:reps,rir:null,type:setType.type};
      if(setType.side){
        set.side=setType.side;
        set.pair=entry.sideCounts[setType.side]++;
        entry.unilateral=true;
      }
      entry.sets.push(set);setCount++;
    });
    sessions.forEach(function(session){delete session.entryByName;session.entries.forEach(function(entry){delete entry.sideCounts;});});
    return {sessions:sessions,skippedRows:skippedRows,setCount:setCount,
      unmappedTypes:unmappedTypes,approximatedTypes:approximatedTypes,source:'lyfta'};
  }
  function localDateTime(timestamp){
    var date=new Date(timestamp);
    return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0')+' '+
      String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0')+':'+String(date.getSeconds()).padStart(2,'0');
  }
  function durationText(milliseconds){
    var totalSeconds=Math.max(0,Math.round((Number(milliseconds)||0)/1000));
    var hours=Math.floor(totalSeconds/3600),minutes=Math.floor(totalSeconds%3600/60),seconds=totalSeconds%60;
    return String(hours).padStart(2,'0')+':'+String(minutes).padStart(2,'0')+':'+String(seconds).padStart(2,'0');
  }
  function csvCell(value){
    var text=value===null||value===undefined?'':String(value);
    var numeric=text.trim()!==''&&Number.isFinite(Number(text.trim()));
    if(!numeric&&/^[=+\-@\t]/.test(text))text="'"+text;
    return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;
  }
  function exportLyfta(sessions,exerciseName,weightUnit){
    if(weightUnit!=='kg'&&weightUnit!=='lb')throw new Error('Unidad de peso no válida');
    var rows=[['Title','Date','Duration','Exercise','Superset id','Weight','Reps','Distance','Time','Set Type']];
    (sessions||[]).slice().sort(function(a,b){
      return String(a.date||'').localeCompare(String(b.date||''))||(Number(a.startedAt)||Number(a.ts)||0)-(Number(b.startedAt)||Number(b.ts)||0);
    }).forEach(function(session){
      var fallbackDate=new Date(String(session.date||'')+'T12:00:00');
      var startedAt=Number(session.startedAt)||Number(session.ts)||fallbackDate.getTime();
      var dateText=localDateTime(startedAt);
      var duration=durationText(session.durationMs);
      (session.entries||[]).forEach(function(entry){
        var exercise=exerciseName(entry.exId);
        (entry.sets||[]).forEach(function(set){
          var kilograms=number(set.w),weight=kilograms===null?'':(weightUnit==='lb'?kilograms/KG_PER_LB:kilograms);
          var weightText=weight===''?'':String(Math.round(weight*1000)/1000);
          var type=(set.side==='left'||set.side==='right')
            ?(set.side==='left'?'LEFT_SET':'RIGHT_SET')
            :(LYFTA_EXPORT_TYPES[set.type]||'NORMAL_SET');
          rows.push([session.routineName||'Entrenamiento',dateText,duration,exercise,'',weightText,set.r,'','',type]);
        });
      });
    });
    return '\ufeff'+rows.map(function(row){return row.map(csvCell).join(',');}).join('\r\n');
  }
  return {parse:parse,parseLyfta:parseLyfta,exportLyfta:exportLyfta,csvCell:csvCell};
});
