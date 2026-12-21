(function(){
'use strict';

var Catalog = SobrecargaCatalog;
var History = SobrecargaHistory;
var Profile = SobrecargaProfile;
var Settings = SobrecargaSettings;
var Library = SobrecargaLibrary;
var RoutineViews = SobrecargaRoutineViews;
var ExerciseList = SobrecargaExerciseList;
var Csv = SobrecargaCsv;

/* ---------- utilidades ---------- */
var $ = function(s, el){ return (el||document).querySelector(s); };
var esc = function(s){ return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
var fmt = function(n){ return (Math.round(n*100)/100).toString().replace('.', ','); };
var fmt1 = function(n){ return (Math.round(n*10)/10).toString().replace('.', ','); };
var num = typeof SobrecargaBackup !== 'undefined' && typeof SobrecargaBackup.parseNumber === 'function'
  ? SobrecargaBackup.parseNumber
  : function(value){
      if(value === null || value === undefined || String(value).trim() === '') return null;
      var raw = String(value).trim();
      if(!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(raw)) return null;
      var number = Number(raw.replace(',', '.'));
      return Number.isFinite(number) ? number : null;
    };
var KG_PER_LB = 0.45359237;
var MAX_WEIGHT_KG = 1000;
var MAX_REPS = 500;
function currentWeightUnit(){ return S && S.profile && S.profile.settings.weightUnit === 'lb' ? 'lb' : 'kg'; }
function fromKg(value){
  var number=Number(value);
  return currentWeightUnit()==='lb' ? number/KG_PER_LB : number;
}
function toKg(value){
  var number=num(value);
  if(number===null) return null;
  var kilograms=currentWeightUnit()==='lb' ? number*KG_PER_LB : number;
  return Math.round(kilograms*10000)/10000;
}
function weightInput(value){
  if(value===null || value===undefined || value==='') return '';
  return fmt(fromKg(value));
}
function weightText(value){
  return weightInput(value)+' '+currentWeightUnit();
}
function weightUnitLabel(){ return currentWeightUnit(); }
function volumeInCurrentUnit(value){ return currentWeightUnit()==='lb' ? Number(value)/KG_PER_LB : Number(value); }
var validWeight = function(v){ var n=num(v); return n !== null && n >= 0 && n <= MAX_WEIGHT_KG; };
var validReps = function(v){ var n=num(v); return n !== null && n > 0 && n <= MAX_REPS; };
var clone = function(o){ return JSON.parse(JSON.stringify(o)); };
var roundTo = function(x, step){ return Math.round(x/step)*step; };
var iso = function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
var parseISO = function(s){ var p = s.split('-').map(Number); return new Date(p[0], p[1]-1, p[2]); };
function validDate(value){
  if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  var parsed=parseISO(value);
  return !isNaN(parsed.getTime()) && iso(parsed)===value;
}
var dFmt = function(s, o){ return new Intl.DateTimeFormat('es-CL', o || {day:'numeric', month:'short'}).format(parseISO(s)); };
var use = function(n){ try { return (window.claude && window.claude.use) ? window.claude.use(n) : Promise.resolve(null); } catch(e){ return Promise.resolve(null); } };
var uid = function(p){ return p + Date.now().toString(36) + Math.random().toString(36).slice(2,5); };
var clientDeviceId = (function(){
  var key='sobrecarga:device-id';
  try { var saved=localStorage.getItem(key); if(saved) return saved; var id=uid('device'); localStorage.setItem(key,id); return id; }
  catch(e){ return uid('device'); }
})();
var clientWriterId=clientDeviceId+':'+uid('tab');

/* ---------- catálogo sugerido y metadatos ---------- */
var LIB = Catalog.LIB;
var EXERCISE_CATALOG = Catalog.EXERCISE_CATALOG || [];
var MUSCLES = Catalog.MUSCLES;
var LEGACY_MUSCLE_IDS = Catalog.LEGACY_MUSCLE_IDS;
var MUSCLE_GROUPS = Catalog.MUSCLE_GROUPS;
var EQUIPMENT_TYPES = Catalog.EQUIPMENT_TYPES;
var MUSCLE_GROUP_DEFAULTS = {
  chest:'chestMid', shoulder:'shoulderLateral', back:'lats', biceps:'bicepsShort',
  triceps:'tricepsLong', forearms:'forearms', quads:'quads', adductors:'adductors',
  hipFlexors:'hipFlexors', hamstrings:'hamstrings', glutes:'glutesMax',
  calves:'calvesGastro', core:'rectusAbdominis', neck:'neck',
  unassigned:'unassigned', other:'other'
};
function exerciseEquipment(ex){ return Object.prototype.hasOwnProperty.call(EQUIPMENT_TYPES,ex&&ex.equipment)?ex.equipment:'other'; }
function equipmentLabel(ex){ return EQUIPMENT_TYPES[exerciseEquipment(ex)]; }
function equipmentFilterOptions(selected){
  return '<option value="">Todo el equipo</option>'+Object.keys(EQUIPMENT_TYPES).map(function(id){
    return '<option value="'+id+'"'+(selected===id?' selected':'')+'>'+esc(EQUIPMENT_TYPES[id])+'</option>';
  }).join('');
}
function muscleGroupFilterOptions(selected){
  return '<option value="">Todos los grupos</option>'+Object.keys(MUSCLE_GROUPS).map(function(id){
    return '<option value="'+esc(id)+'"'+(selected===id?' selected':'')+'>'+esc(MUSCLE_GROUPS[id])+'</option>';
  }).join('');
}
function substitutionFilterKey(kind,id){ return kind+':'+id; }
function substitutionFilter(kind,id){
  return S.substitutionFilters[substitutionFilterKey(kind,id)]||{equipment:'',muscle:''};
}
function filteredSubstitutions(baseId,kind,key){
  var filters=substitutionFilter(kind,key);
  return exerciseSubstitutions(baseId).filter(function(id){
    var ex=exById(id);
    return (!filters.equipment||exerciseEquipment(ex)===filters.equipment) &&
      (!filters.muscle||muscleGroupId(muscleId(ex))===filters.muscle);
  });
}
function muscleGroupId(id){
  return SobrecargaEngine.muscleGroupId(id);
}
var MEASUREMENT_FIELDS = Catalog.MEASUREMENT_FIELDS;

/* ---------- estado ---------- */
var DK_BASE = 'sobrecarga:draft:v1';
var LK_BASE = 'sobrecarga:data:v1';
var RTK_BASE = 'sobrecarga:rest-timer:v1';
var AUTO_BACKUP_BASE_KEY='sobrecarga:auto-backup:v1';
var BACKUP_EXPORT_BASE_KEY='sobrecarga:backup-export:v1';
var DK = DK_BASE;
var LK = LK_BASE;
var TK = 'sobrecarga:tab';
var RTK = RTK_BASE;
var RTOK = RTK + ':owner';
var AUTO_BACKUP_KEY=AUTO_BACKUP_BASE_KEY;
var BACKUP_EXPORT_KEY=BACKUP_EXPORT_BASE_KEY;
var WORKOUT_SIMPLE_KEY='sobrecarga:workout-simple:v1';
function defaultProfile(){ return {v:2, settings:{mode:'rir', targetRir:2, restSeconds:90, warmupRestSeconds:45, weightUnit:'kg', reminderEnabled:false, reminderIntervalDays:3, previousExerciseScope:'any', trainingGoal:'hypertrophy', theme:'auto', loadingTools:[], plateProfiles:[]}, exercises:{}, routines:{}, programs:{}, activeProgramId:null, activeRoutineId:null, goals:{}, measurements:[], recoveryRatings:{}}; }
function trainingGoalLabel(goal){
  var labels={hypertrophy:'Hipertrofia', strength:'Fuerza', volume:'Volumen'};
  return labels[goal] || 'Hipertrofia';
}
function normProfile(p){
  var d = defaultProfile();
  if(!p) return d;
  p = clone(p);
  d.settings = Object.assign(d.settings, p.settings || {});
  if(!['kg','lb'].includes(d.settings.weightUnit)) d.settings.weightUnit='kg';
  if(!Array.isArray(d.settings.loadingTools)) d.settings.loadingTools=[];
  if(!Array.isArray(d.settings.plateProfiles)) d.settings.plateProfiles=[];
  d.settings.reminderEnabled=d.settings.reminderEnabled===true;
  if(![2,3,5,7].includes(Number(d.settings.reminderIntervalDays))) d.settings.reminderIntervalDays=3;
  if(!['any','sameRoutine'].includes(d.settings.previousExerciseScope)) d.settings.previousExerciseScope='any';
  if(!['hypertrophy','strength','volume'].includes(d.settings.trainingGoal)) d.settings.trainingGoal='hypertrophy';
  if(!['auto','light','dark'].includes(d.settings.theme)) d.settings.theme='auto';
  if(![60,90,120,180,300].includes(Number(d.settings.restSeconds))) d.settings.restSeconds = 90;
  if(![0,15,30,45,60,90,120].includes(Number(d.settings.warmupRestSeconds))) d.settings.warmupRestSeconds = 45;
  d.exercises = p.exercises || {};
  d.routines = p.routines || {};
  d.programs = p.programs || {};
  d.activeProgramId = typeof p.activeProgramId === 'string' && Object.prototype.hasOwnProperty.call(d.programs,p.activeProgramId)
    ? p.activeProgramId : null;
  d.activeRoutineId = !d.activeProgramId && typeof p.activeRoutineId === 'string' &&
    Object.prototype.hasOwnProperty.call(d.routines,p.activeRoutineId) ? p.activeRoutineId : null;
  d.goals = p.goals || {};
  d.measurements = Array.isArray(p.measurements) ? p.measurements.filter(function(m){ return isObject(m) && typeof m.id === 'string'; }).map(function(m){ return {id:m.id, date:typeof m.date === 'string' ? m.date : iso(new Date()), values:isObject(m.values) ? clone(m.values) : {}, notes:typeof m.notes === 'string' ? m.notes : ''}; }) : [];
  d.recoveryRatings = {};
  Object.keys(p.recoveryRatings || {}).forEach(function(group){
    var rating=p.recoveryRatings[group];
    if(Object.prototype.hasOwnProperty.call(MUSCLE_GROUPS,group) && group!=='unassigned' &&
      isObject(rating) && [1,2,3].includes(Number(rating.level)) && validDate(rating.date)){
      d.recoveryRatings[group]={level:Number(rating.level),date:rating.date};
    }
  });
  return d;
}
function mergeBackupData(currentProfile,currentSessions,backupProfile,backupSessions){
  var profileHasData=['exercises','routines','programs','goals','recoveryRatings'].some(function(key){
    return Object.keys(currentProfile[key] || {}).length>0;
  }) || (currentProfile.measurements || []).length>0 ||
    (currentProfile.settings&&((currentProfile.settings.loadingTools||[]).length||(currentProfile.settings.plateProfiles||[]).length));
  var mergedProfile=profileHasData ? clone(currentProfile) : clone(backupProfile);
  if(profileHasData){
    ['exercises','routines','programs','goals','recoveryRatings'].forEach(function(key){
      mergedProfile[key]=mergedProfile[key] || {};
      Object.keys(backupProfile[key] || {}).forEach(function(id){
        if(!Object.prototype.hasOwnProperty.call(mergedProfile[key],id)) mergedProfile[key][id]=clone(backupProfile[key][id]);
      });
    });
    var measurementIds={}, measurements=clone(currentProfile.measurements || []);
    measurements.forEach(function(measurement){ measurementIds[measurement.id]=true; });
    (backupProfile.measurements || []).forEach(function(measurement){
      if(!measurementIds[measurement.id]){
        measurementIds[measurement.id]=true;
        measurements.push(clone(measurement));
      }
    });
    mergedProfile.measurements=measurements;
    mergedProfile.settings=Object.assign({},backupProfile.settings||{},currentProfile.settings||{});
    ['loadingTools','plateProfiles'].forEach(function(key){
      var combined=clone(currentProfile.settings&&currentProfile.settings[key]||[]), ids={};
      combined.forEach(function(item){if(item&&typeof item.id==='string') ids[item.id]=true;});
      (backupProfile.settings&&backupProfile.settings[key]||[]).forEach(function(item){
        if(item&&typeof item.id==='string'&&!ids[item.id]){ids[item.id]=true;combined.push(clone(item));}
      });
      mergedProfile.settings[key]=combined;
    });
  }
  var mergedSessions=clone(currentSessions), sessionIds={};
  mergedSessions.forEach(function(session){ sessionIds[session.id]=true; });
  (backupSessions || []).forEach(function(session){
    if(!sessionIds[session.id]){
      sessionIds[session.id]=true;
      mergedSessions.push(clone(session));
    }
  });
  return {profile:mergedProfile,sessions:mergedSessions};
}
function exerciseLoadStep(ex){ return Number(ex.loadStep) > 0 ? Number(ex.loadStep) : (Number(ex.inc) > 0 ? Number(ex.inc) : 2.5); }
function normalizeExerciseAlias(value){
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
}
function inferPrimaryMuscle(name){
  var catalogMatch=catalogExerciseMatch(name);
  if(catalogMatch) return catalogMatch.primaryMuscle;
  var normalized = normalizeExerciseAlias(name), padded = ' ' + normalized + ' ';
  var has = function(words){ return words.some(function(word){ return padded.indexOf(' ' + normalizeExerciseAlias(word) + ' ') !== -1; }); };
  if(has(['antebrazo','antebrazos','forearm','forearms','muneca','wrist curl','reverse wrist curl'])) return 'forearms';
  if(has(['aductor','aductores','adduction','adductor'])) return 'adductors';
  if(has(['abduccion','abduction','abductores','glute med','gluteo medio'])) return 'glutesMed';
  if(has(['curl femoral','leg curl','isquiotibiales','hamstring','peso muerto rumano','romanian deadlift','rdl'])) return 'hamstrings';
  if(has(['pantorrilla','pantorrillas','gemelo','gemelos','calf raise','calves','soleo'])) return has(['soleo','seated']) ? 'calvesSoleus' : 'calvesGastro';
  if(has(['elevacion de piernas','elevaciones de piernas','elevacion piernas','elevaciones piernas','hanging leg raise','hanging knee raise','elevacion de rodillas','elevaciones de rodillas','elevacion rodillas','elevaciones rodillas'])) return 'rectusAbdominis';
  if(has(['crunch','abdominal','abdomen','plancha','plank','oblicuos','oblique'])) return has(['plancha','plank','transverso']) ? 'transverseCore' : 'rectusAbdominis';
  if(has(['triceps','tricep','triceps pressdown','press frances','skull crusher','extension de triceps'])) return 'tricepsLong';
  if(has(['biceps','bicep','curl'])) return 'bicepsShort';
  if(has(['face pull','rear delt','deltoide posterior','posterior de hombro','pajaro','pajaros','reverse fly','elevacion posterior','elevaciones posteriores'])) return 'shoulderPosterior';
  if(has(['elevacion lateral','elevaciones laterales','lateral raise','lateral raises','hombro lateral','deltoide lateral'])) return 'shoulderLateral';
  if(has(['press militar','military press','shoulder press','press hombro','press hombros','press de hombro','press de hombros','overhead press','press arnold','arnold press','elevacion frontal','elevaciones frontales','front raise','front raises','hombro anterior','deltoide anterior'])) return 'shoulderAnterior';
  if(has(['jalon','pulldown','pull down','dominada','dominadas','pull up','pullup','pullover'])) return 'lats';
  if(has(['remo','row','encogimiento','shrug','trapecio','trapezius'])) return has(['shrug','encogimiento','trapecio','trapezius']) ? 'traps' : 'upperBack';
  if(has(['hip thrust','puente de gluteos','glute bridge','patada de gluteo','kickback','peso muerto','deadlift'])) return 'glutesMax';
  if(has(['sentadilla','squat','prensa de piernas','press de piernas','press piernas','leg press','zancada','zancadas','lunge','lunges','extension de cuadriceps','extensiones de cuadriceps','leg extension'])) return 'quads';
  if(has(['press inclinado','incline press'])) return 'chestUpper';
  if(has(['press declinado','decline press'])) return 'chestLower';
  if(has(['press banca','press de banca','bench press','press plano','press de pecho','chest press','flexion de brazos','flexiones de brazos','flexiones','push up','pushup','fondos','apertura','aperturas','fly'])) return 'chestMid';
  return null;
}
function catalogExerciseMatch(name){
  var query = normalizeExerciseAlias(name);
  if(!query) return null;
  var candidates = EXERCISE_CATALOG.filter(function(entry){
    if(!entry || !entry.name) return false;
    var aliases = [entry.name].concat(entry.aliases || []);
    return aliases.some(function(alias){ return normalizeExerciseAlias(alias) === query; });
  });
  return candidates[0] || null;
}
function inferEquipment(name){
  var normalizedName=normalizeExerciseAlias(name);
  var lyftaEquipment={
    'bent over row':'barbell',
    'drag curl':'cable',
    'incline bench press':'barbell',
    'incline triceps extension':'barbell',
    'lateral raise':'dumbbell',
    'one arm bent over row':'dumbbell',
    'revers wrist curl':'barbell',
    'reverse curl':'barbell',
    'reverse grip curl':'barbell',
    'seated hammer curl':'dumbbell',
    'triceps press':'bodyweight',
    'triceps pushdown':'cable'
  };
  if(Object.prototype.hasOwnProperty.call(lyftaEquipment,normalizedName))return lyftaEquipment[normalizedName];
  if(/\b(?:lever|smith|sled|assisted|maquina|machine)\b/.test(normalizedName))return 'machine';
  if(/\b(?:polea|cable)\b/.test(normalizedName))return 'cable';
  if(/\b(?:mancuerna|dumbbell)\b/.test(normalizedName))return 'dumbbell';
  if(/\b(?:barra|barbell)\b/.test(normalizedName))return 'barbell';
  if(/\bband\b/.test(normalizedName))return 'band';
  if(/\b(?:push up|pushup|pull up|pullup|chin up|chinup|dip|dips|plank|dead hang|captains chair)\b/.test(normalizedName))return 'bodyweight';
  return 'other';
}
function catalogExerciseDefaults(name){
  var match = catalogExerciseMatch(name);
  if(!match){
    var primary = inferPrimaryMuscle(name);
    var inferredEquipment=inferEquipment(name);
    if(!primary&&inferredEquipment==='other') return null;
    var inferred={
      sets:3, min:8, max:12, inc:2.5,
      equipment:inferredEquipment, muscle:primary||'unassigned',
      secondaryMuscles:primary?SobrecargaEngine.inferSecondaryMuscles(primary,name):[]
    };
    if(primary)inferred.muscleMapping='suggested';
    return inferred;
  }
  var libraryDefaults = LIB.filter(function(item){ return normalizeExerciseAlias(item.name) === normalizeExerciseAlias(match.name); })[0];
  return {
    sets: libraryDefaults ? libraryDefaults.sets : 3,
    min: libraryDefaults ? libraryDefaults.min : 8,
    max: libraryDefaults ? libraryDefaults.max : 12,
    inc: libraryDefaults ? libraryDefaults.inc : 2.5,
    equipment: match.equipment || 'other',
    muscle: match.primaryMuscle || 'unassigned',
    secondaryMuscles: Array.isArray(match.secondaryMuscles) ? match.secondaryMuscles.slice() : [],
    muscleMapping: 'catalog',
    catalogId: match.id || null
  };
}
function muscleId(ex){
  var id=LEGACY_MUSCLE_IDS[ex.muscle] || ex.muscle;
  return Object.prototype.hasOwnProperty.call(MUSCLES, id) ? id : 'unassigned';
}
function simpleMuscleSummaryName(id){
  var normalized = LEGACY_MUSCLE_IDS[id] || id || 'unassigned';
  if(!Object.prototype.hasOwnProperty.call(MUSCLES, normalized)) normalized = 'unassigned';
  var group = SobrecargaEngine.muscleGroupId(normalized);
  var map = {
    chest:'Pecho',
    shoulder:'Hombros',
    back:'Espalda',
    biceps:'Bíceps',
    triceps:'Tríceps',
    forearms:'Antebrazos',
    quads:'Cuádriceps',
    adductors:'Aductores',
    hipFlexors:'Flexores de cadera',
    hamstrings:'Isquiotibiales',
    glutes:'Glúteos',
    calves:'Pantorrillas',
    core:'Core',
    neck:'Cuello',
    unassigned:'Sin asignar',
    other:'Otro'
  };
  return map[group] || MUSCLES[normalized] || 'Sin asignar';
}
function muscleOptionLabel(id){
  var normalized = LEGACY_MUSCLE_IDS[id] || id || 'unassigned';
  if(!Object.prototype.hasOwnProperty.call(MUSCLES, normalized)) normalized = 'unassigned';
  var base = MUSCLES[normalized] || 'Sin asignar';
  var group = simpleMuscleSummaryName(normalized);
  if(!base || base === group || base === 'Sin asignar') return group;
  var labels = {
    chestUpper:'Pecho · superior', chestMid:'Pecho · medio', chestLower:'Pecho · inferior',
    shoulderAnterior:'Hombros · anterior', shoulderLateral:'Hombros · lateral', shoulderPosterior:'Hombros · posterior',
    lats:'Espalda · dorsales', upperBack:'Espalda · alta', lowerBack:'Espalda · baja', traps:'Espalda · trapecio', serratus:'Pecho · serrato',
    bicepsLong:'Bíceps · larga', bicepsShort:'Bíceps · corta', brachialis:'Bíceps · braquial', forearms:'Antebrazos',
    tricepsLong:'Tríceps · larga', tricepsLateral:'Tríceps · lateral', tricepsMedial:'Tríceps · medial',
    quads:'Cuádriceps', adductors:'Aductores', hamstrings:'Isquiotibiales', glutesMax:'Glúteos · mayor', glutesMed:'Glúteos · medio',
    calvesGastro:'Pantorrillas · gastrocnemio', calvesSoleus:'Pantorrillas · sóleo', tibialis:'Pantorrillas · tibial',
    rectusAbdominis:'Core · recto', obliques:'Core · oblicuos', transverseCore:'Core · profundo',
    neck:'Cuello', other:'Otro', unassigned:'Sin asignar'
  };
  return labels[normalized] || group;
}
function muscleOptions(selected){
  return Object.keys(MUSCLES).map(function(id){
    return '<option value="' + id + '"' + (muscleId({muscle:selected}) === id ? ' selected' : '') + '>' + esc(muscleOptionLabel(id)) + '</option>';
  }).join('');
}
function muscleGroupOptions(selected){
  return Object.keys(MUSCLE_GROUPS).map(function(id){
    return '<option value="' + esc(id) + '"' + (selected === id ? ' selected' : '') + '>' + esc(MUSCLE_GROUPS[id]) + '</option>';
  }).join('');
}
function exerciseMuscleSummary(ex){
  var assignments = muscleAssignments(ex);
  if(!assignments.length) return 'Sin asignar';
  var summary = [];
  assignments.forEach(function(assignment){
    var label = simpleMuscleSummaryName(assignment.id);
    if(summary.indexOf(label) < 0) summary.push(label);
  });
  return summary.slice(0,3).join(' + ') + (summary.length > 3 ? ' + más' : '');
}
function curatedMuscleProfile(ex){
  var profile=SobrecargaEngine.curatedMuscleProfile(ex&&ex.name);
  return profile&&profile.muscle===muscleId(ex||{})?profile:null;
}
function normalizedSecondaryMuscles(ex){
  var explicit=(ex.secondaryMuscles||[]).map(function(id){ return LEGACY_MUSCLE_IDS[id] || id; }).filter(function(id){ return MUSCLES[id] && id!==muscleId(ex); });
  if(explicit.length || Array.isArray(ex.secondaryMuscles)) return explicit.filter(function(id,index){ return explicit.indexOf(id)===index; });
  var profile=curatedMuscleProfile(ex);
  if(profile) return profile.secondaryMuscles.filter(function(id){ return MUSCLES[id] && id!==muscleId(ex); });
  return SobrecargaEngine.inferSecondaryMuscles(muscleId(ex),ex.name).filter(function(id,index,all){ return MUSCLES[id] && id!==muscleId(ex) && all.indexOf(id)===index; });
}
function muscleAssignmentSource(ex){
  if(ex.muscleMapping==='manual') return 'manual';
  if(ex.muscleMapping==='suggested') return 'suggested';
  if(Array.isArray(ex.secondaryMuscles)) return ex.muscleMapping==='catalog'?'catalog':'manual';
  return curatedMuscleProfile(ex)?'catalog':'suggested';
}
function muscleAssignmentSourceLabel(ex){
  var source=muscleAssignmentSource(ex);
  return source==='catalog'?'Sugerencia curada del catálogo':source==='suggested'?'Sugerencia automática por nombre':'Configuración personal';
}
function muscleAssignments(ex){
  var primary = muscleId(ex);
  return SobrecargaEngine.muscleAssignments(primary,normalizedSecondaryMuscles(ex));
}
function latestBodyWeight(date){
  var matches=(S.profile.measurements||[]).filter(function(m){ return m.values && Number(m.values.weight)>=0 && typeof m.date==='string' && (!date || m.date<=date); }).sort(function(a,b){ return b.date.localeCompare(a.date); });
  return matches.length ? Number(matches[0].values.weight) : null;
}
function effectiveWeight(ex, set, date){
  if(ex.loadMode !== 'bodyweight') return Number(set.w);
  var added = Number(set.w); if(!isFinite(added) || added < 0) return Number(set.w);
  var bodyWeight = latestBodyWeight(date);
  return bodyWeight === null ? added : SobrecargaEngine.effectiveBodyweight(bodyWeight,added,ex.bodyweightPercent === undefined ? 100 : ex.bodyweightPercent);
}
function effectiveSetsFor(ex, sets, date){
  return sets.map(function(set){ var copy=clone(set); copy.w=effectiveWeight(ex,set,date); return copy; });
}
function blankDraft(){ return {date:null, startedAt:null, routineId:null, programId:null, entries:[], collapsedEntryIds:[]}; }
function normalizeDraft(value){
  var draft=Object.assign(blankDraft(), value);
  draft.entries.forEach(function(entry){ if(!entry.uiId) entry.uiId=uid('entry_'); });
  draft.collapsedEntryIds=Array.isArray(draft.collapsedEntryIds)
    ? draft.collapsedEntryIds.filter(function(id){ return typeof id==='string'; })
    : [];
  return draft;
}
function safeJsonParseLocal(raw){
  if(typeof raw !== 'string') return null;
  if(typeof SobrecargaBackup !== 'undefined' && SobrecargaBackup && typeof SobrecargaBackup.safeJsonParse === 'function') return SobrecargaBackup.safeJsonParse(raw);
  try {
    var parsed = JSON.parse(raw);
    if(parsed !== null && typeof parsed === 'object'){
      var unsafe = Object.keys(parsed).some(function(key){ return key === '__proto__' || key === 'constructor' || key === 'prototype'; });
      if(unsafe) return null;
      var stack = [parsed];
      var seen = [];
      while(stack.length){
        var current = stack.pop();
        if(current === null || typeof current !== 'object') continue;
        if(seen.indexOf(current) >= 0) continue;
        seen.push(current);
        var proto = Object.getPrototypeOf(current);
        if(proto !== Object.prototype && proto !== Array.prototype && proto !== null) return null;
        Object.keys(current).forEach(function(key){
          if(key === '__proto__' || key === 'constructor' || key === 'prototype') { unsafe = true; }
          if(current[key] && typeof current[key] === 'object') stack.push(current[key]);
        });
        if(unsafe) break;
      }
      if(unsafe) return null;
    }
    return parsed;
  } catch(e){ return null; }
}
function loadDraft(){
  try {
    var raw = localStorage.getItem(DK);
    var d = safeJsonParseLocal(raw);
    if(d && Array.isArray(d.entries)) return normalizeDraft(d);
  } catch(e){}
  return blankDraft();
}
function loadRestEnd(){
  try { var value = Number(localStorage.getItem(RTK)); return isFinite(value) && value > Date.now() ? value : null; } catch(e){ return null; }
}
function loadRestOwner(){
  try {
    if(!loadRestEnd()){ localStorage.removeItem(RTOK); return null; }
    return localStorage.getItem(RTOK) || null;
  } catch(e){ return null; }
}
var S = {
  ready:false, kind:'local', canDownload:false, syncUnavailable:false, cloudSyncing:false,
  draftSaveState:'saved', historyQuery:'', historyRange:'all',
  profile:defaultProfile(), sessions:[], draft:loadDraft(),
  tab:'hoy', picker:false, pkMode:'day', openEx:null, openCfg:null, confirm:null, justSaved:null, redit:null,
  librarySection:'programas', libraryQuery:'', selectedProgram:null, selectedRoutine:null, pedit:null, historyDetailId:null, profileSection:'resumen', settingsSection:'home', exerciseSort:'recent', measurementForm:false, collapsedEntries:new Set(), substitutionFilters:{},screenAwake:false,
  restEndsAt:loadRestEnd(), restOwner:loadRestOwner(), pendingImport:null, pendingCsvImport:null,
  csvImportFormat:'sobrecarga', csvExportFormat:'sobrecarga', csvImportProgress:null,
  pendingRoutine:null, sessionEdit:null, finishSaving:false, goalNew:false, progressMetric:'estimated', anomalySignature:'', pendingSubstitution:null, simpleWorkoutMode:false, loadingCalc:null
};
S.collapsedEntries=new Set(S.draft.collapsedEntryIds || []);
var screenWakeLock=null;
var restAudioContext=null;
try { S.simpleWorkoutMode=localStorage.getItem(WORKOUT_SIMPLE_KEY)==='1'; } catch(e){}
try { var t0 = localStorage.getItem(TK); if(t0) S.tab = t0; } catch(e){}
if(S.tab === 'ejercicios') S.tab = 'rutinas';
var activeStorageUserId=null;
var storageScopeGeneration=0;
function setStorageScope(userId){
  var nextUserId=userId ? String(userId) : null;
  if(nextUserId===activeStorageUserId) return false;
  activeStorageUserId=nextUserId;
  storageScopeGeneration++;
  var scopedKey=function(baseKey){ return SobrecargaStore.storageKeyForUser(baseKey,nextUserId); };
  DK=scopedKey(DK_BASE);
  LK=scopedKey(LK_BASE);
  RTK=scopedKey(RTK_BASE);
  RTOK=RTK+':owner';
  AUTO_BACKUP_KEY=scopedKey(AUTO_BACKUP_BASE_KEY);
  BACKUP_EXPORT_KEY=scopedKey(BACKUP_EXPORT_BASE_KEY);
  clearTimeout(profTimer);
  profTimer=null;
  profDirty=false;
  clearTimeout(cloudDraftTimer);
  cloudDraftTimer=null;
  S.profile=defaultProfile();
  S.sessions=[];
  S.draft=loadDraft();
  S.collapsedEntries=new Set(S.draft.collapsedEntryIds||[]);
  S.restEndsAt=loadRestEnd();
  S.restOwner=loadRestOwner();
  S.confirm=null;
  S.redit=null;
  S.pedit=null;
  S.historyDetailId=null;
  S.sessionEdit=null;
  S.pendingImport=null;
  S.pendingCsvImport=null;
  S.csvImportProgress=null;
  S.pendingRoutine=null;
  S.loadingCalc=null;
  S.justSaved=null;
  S.finishSaving=false;
  S.cloudSyncing=false;
  S.anomalySignature='';
  return true;
}
function isCurrentStorageScope(generation){ return generation===storageScopeGeneration; }
function refreshDraftSaveStatus(){
  var status=$('#draft-save-status');
  if(!status) return;
  var labels={saving:'Guardando…',saved:'Guardado en este dispositivo',synced:'Guardado y sincronizado',localOnly:'Guardado local · sincronización pendiente',error:'No se pudo guardar'};
  status.textContent=labels[S.draftSaveState]||labels.saved;
  status.dataset.state=S.draftSaveState;
}
function saveDraft(syncCloud){
  try {
    localStorage.setItem(DK, JSON.stringify(S.draft));
    draftSaveWarningShown = false;
    if(S.kind==='cloud' && S.ready && !S.syncUnavailable && Store.firebaseDb && Store.firebaseUser && syncCloud !== false){
      S.draftSaveState='saving'; refreshDraftSaveStatus();
      clearTimeout(cloudDraftTimer);
      cloudDraftTimer=setTimeout(function(){
        var payload=clone(S.draft); payload.updatedAt=Date.now(); payload.restEndsAt=S.restEndsAt || null; payload.restOwner=S.restOwner || null;
        Store.firebaseDb.collection('users').doc(Store.firebaseUser.uid).collection('app').doc('draft').set(payload).then(function(){
          S.draftSaveState='synced'; refreshDraftSaveStatus();
        }).catch(function(error){
          console.warn('No se pudo sincronizar el entreno en curso',error);
          S.draftSaveState='localOnly'; refreshDraftSaveStatus();
          toast('No se pudo sincronizar el entreno en curso');
        });
      }, 350);
    }else if(S.syncUnavailable || (S.kind==='cloud' && !S.ready)) S.draftSaveState='localOnly';
    else S.draftSaveState='saved';
    refreshDraftSaveStatus();
    return true;
  } catch(e){
    S.draftSaveState='error'; refreshDraftSaveStatus();
    if(!draftSaveWarningShown){ toast('No se pudo guardar el entreno en curso. Copia tus datos antes de salir'); draftSaveWarningShown = true; }
    return false;
  }
}
if(S.draft.entries.length && !S.draft.startedAt){ S.draft.startedAt = Date.now(); saveDraft(); }

function formatDuration(ms){
  var seconds = Math.max(0, Math.floor(ms / 1000));
  var hours = String(Math.floor(seconds / 3600)).padStart(2, '0');
  var minutes = String(Math.floor(seconds % 3600 / 60)).padStart(2, '0');
  var remainder = String(seconds % 60).padStart(2, '0');
  return hours + ':' + minutes + ':' + remainder;
}
function updateWorkoutClock(){
  var el = $('#workout-clock');
  if(el && S.draft.startedAt) el.textContent = formatDuration(Date.now() - S.draft.startedAt);
}
function saveRestEnd(syncCloud){
  try {
    if(S.restEndsAt){
      localStorage.setItem(RTK, String(S.restEndsAt));
      if(S.restOwner) localStorage.setItem(RTOK, S.restOwner);
      else localStorage.removeItem(RTOK);
    }else{
      S.restOwner=null;
      localStorage.removeItem(RTK);
      localStorage.removeItem(RTOK);
    }
    if(['cloud'].includes(S.kind) && syncCloud !== false) saveDraft();
  } catch(e){ toast('No se pudo guardar el temporizador'); }
}
function startRest(seconds, owner){
  armRestAlert();
  S.restEndsAt = Date.now() + seconds * 1000;
  S.restOwner = owner || null;
  saveRestEnd();
  refreshRestTimerSection();
}
function armRestAlert(){
  if(restAudioContext || !window.AudioContext && !window.webkitAudioContext) return;
  var AudioContextCtor=window.AudioContext || window.webkitAudioContext;
  try{
    restAudioContext=new AudioContextCtor();
    if(restAudioContext.state==='suspended') restAudioContext.resume().catch(function(error){
      console.warn('No se pudo activar el sonido del descanso',error);
    });
  }catch(error){
    console.warn('El sonido de descanso no está disponible',error);
    restAudioContext=null;
  }
}
function notifyRestComplete(){
  if(navigator.vibrate) navigator.vibrate([180,80,180]);
  if(!restAudioContext) return;
  try{
    var now=restAudioContext.currentTime;
    var oscillator=restAudioContext.createOscillator();
    var gain=restAudioContext.createGain();
    oscillator.type='sine';
    oscillator.frequency.setValueAtTime(880,now);
    oscillator.frequency.setValueAtTime(660,now+0.16);
    gain.gain.setValueAtTime(0.0001,now);
    gain.gain.exponentialRampToValueAtTime(0.16,now+0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001,now+0.34);
    oscillator.connect(gain); gain.connect(restAudioContext.destination);
    oscillator.start(now); oscillator.stop(now+0.36);
  }catch(error){
    console.warn('No se pudo reproducir el aviso de descanso',error);
  }
}
function cancelRestForRow(row){
  if(row && row.restToken && S.restOwner === row.restToken){
    S.restEndsAt=null;
    S.restOwner=null;
    saveRestEnd();
  }
}
function restStateForRows(rows){
  if(!S.restEndsAt || !S.restOwner || !rows.some(function(row){ return row && row.restToken===S.restOwner && row.restTriggered; })) return null;
  return {endsAt:S.restEndsAt, owner:S.restOwner};
}
function restoreRestAfterUndo(rows, state){
  if(!state || state.endsAt<=Date.now() || (S.restEndsAt && S.restEndsAt>Date.now())) return;
  if(!rows.some(function(row){ return row && row.restToken===state.owner && row.restTriggered; })) return;
  S.restEndsAt=state.endsAt;
  S.restOwner=state.owner;
  saveRestEnd();
}
function syncCollapsedEntries(){
  var activeIds={};
  var changed=false;
  S.draft.entries.forEach(function(entry){
    if(!entry.uiId){ entry.uiId=uid('entry_'); changed=true; }
    activeIds[entry.uiId]=true;
  });
  var collapsed=(Array.isArray(S.draft.collapsedEntryIds) ? S.draft.collapsedEntryIds : [])
    .filter(function(id){ return activeIds[id]; });
  if(collapsed.length !== (S.draft.collapsedEntryIds || []).length) changed=true;
  S.draft.collapsedEntryIds=collapsed;
  S.collapsedEntries=new Set(collapsed);
  if(changed) saveDraft();
}
function restTimerHtml(){
  if(!S.draft.entries.length) return '';
  var restSeconds = Number(S.profile.settings.restSeconds) || 90;
  var remaining = S.restEndsAt ? Math.max(0, Math.ceil((S.restEndsAt - Date.now()) / 1000)) : 0;
  var clock = S.restEndsAt
    ? String(Math.floor(remaining / 60)).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0')
    : 'Listo';
  return '<section class="rest-timer" id="rest-timer" aria-live="polite"><div><span class="lab">Descanso</span><strong class="num" id="rest-clock">' +
    clock + '</strong></div><div class="row">' +
    '<button class="btn ghost sm" data-act="rest-start">Iniciar ' + Math.floor(restSeconds / 60) + ':' + String(restSeconds % 60).padStart(2, '0') + '</button>' +
    (S.restEndsAt ? '<button class="btn ghost sm" data-act="rest-add">+30 s</button><button class="btn ghost sm" data-act="rest-stop">Detener</button>' : '') +
    '</div></section>';
}
function refreshRestTimerSection(){
  var el = $('#rest-timer');
  if(!el) return;
  var html = restTimerHtml();
  if(html) el.outerHTML = html;
  else el.remove();
  updateRestTimer();
}
function updateRestTimer(){
  var el = $('#rest-clock');
  if(!S.restEndsAt){ if(el) el.textContent = 'Listo'; return; }
  var remaining = S.restEndsAt - Date.now();
  if(remaining <= 0){
    S.restEndsAt = null; S.restOwner=null; saveRestEnd();
    notifyRestComplete();
    refreshRestTimerSection();
    toast('Descanso terminado');
    return;
  }
  if(el){
    var total = Math.ceil(remaining / 1000);
    el.textContent = String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
}

var toastTimer;
var draftSaveWarningShown = false;
function toast(msg, actionLabel, action){
  var el = $('#toast'); el.textContent = msg;
  if(actionLabel && action){
    var button = document.createElement('button');
    button.type = 'button'; button.className = 'toast-action'; button.textContent = actionLabel;
    button.addEventListener('click', function(){
      clearTimeout(toastTimer); el.hidden = true; action();
    }, {once:true});
    el.appendChild(button);
  }
  el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ el.hidden = true; }, action ? 5000 : 2600);
}

/* ---------- almacenamiento: cuenta (db) o este navegador ---------- */
var profTimer = null, profBusy = false, profDirty = false;
var cloudDraftTimer = null;
var cloudLoadingTimer = null, cloudUnsubs = [];
function withTimeout(promise, timeoutMs, message){
  return new Promise(function(resolve,reject){
    var timer=setTimeout(function(){ reject(new Error(message)); },timeoutMs);
    Promise.resolve(promise).then(function(value){
      clearTimeout(timer);
      resolve(value);
    },function(error){
      clearTimeout(timer);
      reject(error);
    });
  });
}
var Store = {
  ref:null, col:null, cloudDataStore:null, firebaseAuth:null, firebaseDb:null, firebaseUser:null, cloudGeneration:0,
  detachCloudListeners:function(){
    cloudUnsubs.forEach(function(unsubscribe){ unsubscribe(); });
    cloudUnsubs=[];
  },
  readLocalData:function(){
    var data=Store.readLocalDataSnapshot();
    if(data && isObject(data)){
      S.profile=normProfile(data.profile);
      S.sessions=Array.isArray(data.sessions) ? data.sessions : [];
    }
    return data;
  },
  readLocalDataSnapshot:function(){
    try {
      var data=safeJsonParseLocal(localStorage.getItem(LK));
      return data;
    } catch(error){
      console.warn('No se pudieron leer los datos locales',error);
      return null;
    }
  },
  fallbackToLocal:function(generation, profile, sessions, message){
    if(generation!==Store.cloudGeneration) return;
    Store.cloudGeneration++;
    Store.detachCloudListeners();
    clearTimeout(cloudLoadingTimer);
    cloudLoadingTimer=null;
    S.profile=profile;
    S.sessions=sessions;
    S.kind='local';
    S.syncUnavailable=true;
    S.ready=true;
    Store.saveLocal();
    createAutoBackup();
    render();
    toast(message);
  },
  init:function(){
    use('downloads').then(function(d){ S.canDownload = !!d; if(S.ready) render(); }).catch(function(){});
    if(window.firebase && window.SOBRECARGA_FIREBASE_CONFIG){
      try{
        var firebaseApp = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(window.SOBRECARGA_FIREBASE_CONFIG);
        Store.firebaseAuth = firebase.auth(firebaseApp);
        Store.firebaseDb = firebase.firestore(firebaseApp);
        Store.firebaseAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function(error){
          console.warn('No se pudo mantener la sesión de Firebase entre visitas',error);
          toast('La sesión podría no mantenerse al cerrar el navegador');
        });
        var redirectPending=false;
        try{ redirectPending=sessionStorage.getItem('sobrecarga-google-redirect')==='1'; }catch(e){}
        Store.firebaseAuth.getRedirectResult().then(function(result){
          try{ sessionStorage.removeItem('sobrecarga-google-redirect'); }catch(e){}
          if(result && result.user){ Store.startFirebase(result.user); }
        }).catch(function(error){
          try{ sessionStorage.removeItem('sobrecarga-google-redirect'); }catch(e){}
          console.warn('No se pudo completar el inicio de sesión con Google', error);
          if(error && error.code) toast('No se pudo iniciar sesión (' + error.code + '). En Brave, desactiva Shields para esta página o permite cookies de Google.');
        });
        if(redirectPending) setTimeout(function(){
          if(!S.cloudUser){
            try{ sessionStorage.removeItem('sobrecarga-google-redirect'); }catch(e){}
            toast('Google regresó sin iniciar la cuenta. En Brave desactiva Shields para esta página y permite las cookies de accounts.google.com y firebaseapp.com.');
          }
        }, 15000);
        var authResolved=false;
        Store.firebaseAuth.onAuthStateChanged(function(user){
          authResolved=true;
          if(user) Store.startFirebase(user);
          else { S.cloudUser=null; Store.startLocal(); }
        });
        setTimeout(function(){ if(!authResolved && !S.ready){ Store.startLocal(); } }, 8000);
        return;
      }catch(error){ console.warn('Firebase no disponible', error); }
    }
    Promise.all([use('user'), use('db')]).then(function(r){
      var user = r[0], db = r[1];
      if(!user || !db) return null;
      return user.id().then(function(id){ return id ? {db:db, id:id} : null; });
    }).catch(function(){ return null; }).then(function(ok){
      if(ok) Store.startDb(ok.db, ok.id); else Store.startLocal();
    });
  },
  startFirebase:function(user){
    Store.detachCloudListeners();
    clearTimeout(cloudLoadingTimer);
    cloudLoadingTimer=null;
    Store.cloudGeneration++;
    var generation=Store.cloudGeneration;
    var legacyLocalData=activeStorageUserId===null ? Store.readLocalDataSnapshot() : null;
    var hasLegacyLocalData=!!(legacyLocalData && (
      (legacyLocalData.sessions||[]).length ||
      Object.keys(legacyLocalData.profile&&legacyLocalData.profile.exercises||{}).length ||
      Object.keys(legacyLocalData.profile&&legacyLocalData.profile.routines||{}).length
    ));
    setStorageScope(user.uid);
    S.ready=false;
    S.syncUnavailable=false;
    S.cloudUser=user;
    S.kind='cloud';
    Store.firebaseUser=user;
    var localData=Store.readLocalData();
    if(hasLegacyLocalData) localData=legacyLocalData;
    var localProfile=clone(localData.profile || defaultProfile()), localSessions=clone(localData.sessions || []);
    render();
    if(hasLegacyLocalData) toast('Encontramos datos locales anteriores. Se intentarán migrar a esta cuenta sin borrar los datos del navegador.');
    var root=Store.firebaseDb.collection('users').doc(user.uid);
    Store.ref=root.collection('app').doc('state');
    Store.col=root.collection('sessions');
    Store.cloudDataStore=SobrecargaStore.createCloudDataStore({
      userId:user.uid,ref:Store.ref,col:Store.col,storage:localStorage,clone:clone,stampSession:stampSession,localKey:LK
    });
    cloudLoadingTimer=setTimeout(function(){
      Store.fallbackToLocal(generation,localProfile,localSessions,'No se pudo conectar con la cuenta. Los cambios se guardan en este navegador; al recuperar conexión, usa «Sincronizar ahora».');
    },12000);
    var cloudDataStore=Store.cloudDataStore;
    var migration=cloudDataStore.migrateLocalDataOnce(localData);
    migration.then(function(){
      if(generation!==Store.cloudGeneration) return;
      var gotProfile=false, gotSessions=false, gotDraft=false, sessionsReconciled=false, sessionsReconciliation=null;
      var done=function(){ if(gotProfile && gotSessions && gotDraft){ S.ready=true; Store.saveLocal(); createAutoBackup(); render(); } };
      cloudUnsubs.push(Store.ref.onSnapshot({includeMetadataChanges:true},function(snap){
        if(generation!==Store.cloudGeneration) return;
        if(!snap.metadata || snap.metadata.fromCache) return;
        if(!(profDirty || profBusy)){
          if(snap.exists) S.profile=normProfile(snap.data());
          else S.profile=defaultProfile();
        }
        gotProfile=true; done();
        if(gotProfile && gotSessions && gotDraft){ clearTimeout(cloudLoadingTimer); cloudLoadingTimer=null; }
      }, function(error){
        if(generation!==Store.cloudGeneration) return;
        console.warn('No se pudo descargar el perfil de Firebase',error);
        clearTimeout(cloudLoadingTimer); cloudLoadingTimer=null;
        Store.fallbackToLocal(generation,localProfile,localSessions,'No se pudieron descargar los datos de la cuenta. Se seguirá guardando en este navegador; usa «Sincronizar ahora» cuando vuelva la conexión.');
      }));
      cloudUnsubs.push(Store.col.onSnapshot({includeMetadataChanges:true},function(snap){
        if(generation!==Store.cloudGeneration) return;
        if(!snap.metadata || snap.metadata.fromCache) return;
        var remoteSessions=snap.docs.map(function(d){ return clone(d.data()); });
        if(sessionsReconciliation) return;
        var currentLocalData=Store.readLocalDataSnapshot()||localData;
        if(sessionsReconciled){
          sessionsReconciliation=cloudDataStore.uploadPendingLocalSessions(currentLocalData,remoteSessions).then(function(result){
            if(generation!==Store.cloudGeneration) return;
            S.sessions=SobrecargaStore.mergeCloudSessions(remoteSessions,result.sessions);
            sessionsReconciliation=null;
            gotSessions=true; done();
            if(result.count) toast('Se subieron '+result.count+' entreno'+(result.count===1?' guardado':'s guardados')+' en este dispositivo');
            if(gotProfile && gotSessions && gotDraft){ clearTimeout(cloudLoadingTimer); cloudLoadingTimer=null; }
          }).catch(function(error){
            if(generation!==Store.cloudGeneration) return;
            console.warn('No se pudieron subir entrenos locales pendientes',error);
            Store.fallbackToLocal(generation,clone(S.profile),currentLocalData.sessions||localSessions,'No se pudieron subir los entrenos guardados en este dispositivo. Se conservaron localmente; vuelve a intentar sincronizar.');
          });
          return;
        }
        sessionsReconciliation=cloudDataStore.uploadPendingLocalSessions(currentLocalData,remoteSessions).then(function(result){
          if(generation!==Store.cloudGeneration) return;
          S.sessions=SobrecargaStore.mergeCloudSessions(remoteSessions,result.sessions);
          sessionsReconciled=true;
          sessionsReconciliation=null;
          gotSessions=true; done();
          if(result.count) toast('Se subieron '+result.count+' entreno'+(result.count===1?' guardado':'s guardados')+' en este dispositivo');
          if(gotProfile && gotSessions && gotDraft){ clearTimeout(cloudLoadingTimer); cloudLoadingTimer=null; }
        }).catch(function(error){
          if(generation!==Store.cloudGeneration) return;
          console.warn('No se pudieron subir entrenos locales pendientes',error);
          Store.fallbackToLocal(generation,clone(S.profile),currentLocalData.sessions||localSessions,'No se pudieron subir los entrenos guardados en este dispositivo. Se conservaron localmente; vuelve a intentar sincronizar.');
        });
      }, function(error){
        if(generation!==Store.cloudGeneration) return;
        console.warn('No se pudieron descargar los entrenos de Firebase',error);
        clearTimeout(cloudLoadingTimer); cloudLoadingTimer=null;
        var fallbackData=Store.readLocalDataSnapshot()||localData;
        Store.fallbackToLocal(generation,clone(S.profile),fallbackData.sessions||localSessions,'No se pudieron descargar los entrenos. Se seguirá guardando en este navegador; usa «Sincronizar ahora» cuando vuelva la conexión.');
      }));
      root.collection('app').doc('draft').get({source:'server'}).then(function(snap){
        if(generation!==Store.cloudGeneration) return;
        if(snap.exists && snap.data() && Array.isArray(snap.data().entries)){
          var remoteDraft=normalizeDraft(snap.data());
          if(!S.draft.entries.length || remoteDraft.updatedAt >= (S.draft.updatedAt||0)){
            S.draft=remoteDraft;
            var remoteRestEnd=Number(remoteDraft.restEndsAt);
            S.restEndsAt=isFinite(remoteRestEnd) && remoteRestEnd>Date.now() ? remoteRestEnd : null;
            S.restOwner=S.restEndsAt && typeof remoteDraft.restOwner==='string' ? remoteDraft.restOwner : null;
            saveRestEnd(false);
            saveDraft(false);
          }
        }else if(S.draft.entries.length || S.draft.startedAt){
          saveDraft(false);
        }
        gotDraft=true; done();
        if(gotProfile && gotSessions && gotDraft){ clearTimeout(cloudLoadingTimer); cloudLoadingTimer=null; }
      }).catch(function(error){
        if(generation!==Store.cloudGeneration) return;
        console.warn('No se pudo descargar el entreno en curso de Firebase',error);
        Store.fallbackToLocal(generation,localProfile,localSessions,'No se pudo comprobar el entreno en curso de la cuenta. Se conservaron los datos locales y no se sincronizarán hasta verificar la nube.');
      });
    }).catch(function(error){
      if(generation!==Store.cloudGeneration) return;
      console.warn('Migración local a Firebase fallida',error);
      Store.fallbackToLocal(generation,localProfile,localSessions,'No se pudo completar la migración. Se mantienen tus datos en este navegador; sincroniza cuando vuelva la conexión.');
    });
  },
  signIn:function(){
    if(!Store.firebaseAuth) return Promise.reject(new Error('Firebase no inicializado'));
    var provider=new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({prompt:'select_account'});
    return Store.firebaseAuth.signInWithPopup(provider).catch(function(error){
      if(error && ['auth/popup-blocked','auth/popup-closed-by-user','auth/web-storage-unsupported','auth/operation-not-supported-in-this-environment'].includes(error.code)){
        try{ sessionStorage.setItem('sobrecarga-google-redirect','1'); }catch(e){}
        return Store.firebaseAuth.signInWithRedirect(provider);
      }
      throw error;
    });
  },
  signOut:function(){ return Store.firebaseAuth ? Store.firebaseAuth.signOut() : Promise.resolve(); },
  startLocal:function(){
    Store.cloudGeneration++;
    Store.detachCloudListeners();
    clearTimeout(cloudLoadingTimer);
    cloudLoadingTimer=null;
    setStorageScope(null);
    S.kind = 'local';
    S.cloudUser=null;
    Store.firebaseUser=null;
    Store.cloudDataStore=null;
    S.syncUnavailable=false;
    Store.readLocalData();
    S.ready = true; createAutoBackup(); render();
  },
  syncToCloud:function(){
    if(!Store.firebaseUser || !Store.ref || !Store.col) return Promise.reject(new Error('No hay una cuenta de Firebase disponible'));
    if(typeof navigator!=='undefined' && navigator.onLine===false){
      return Promise.reject(new Error('No hay conexión a internet. Tus datos locales se conservaron; vuelve a intentarlo cuando estés conectado.'));
    }
    if(!S.ready || S.syncUnavailable || S.kind!=='cloud'){
      return Promise.reject(new Error('La cuenta no terminó de cargar. Vuelve a conectar antes de sincronizar; no se subieron datos para proteger los que ya están en la nube.'));
    }
    var user=Store.firebaseUser;
    var cloudDataStore=Store.cloudDataStore;
    var profile=clone(S.profile), sessions=clone(S.sessions);
    var cloudDraftRef=Store.firebaseDb.collection('users').doc(user.uid).collection('app').doc('draft');
    var profileWrite=withTimeout(
      Store.saveProfileNow(),
      15000,
      'Firebase no respondió al guardar el perfil. Tus datos locales se conservaron; revisa la conexión y vuelve a intentar.'
    );
    var sessionsWrite=sessions.reduce(function(queue,session){
      return queue.then(function(){
        return withTimeout(
          cloudDataStore.saveSession(session,profile,sessions),
          15000,
          'Firebase no respondió al guardar tus entrenamientos. Tus datos locales se conservaron; revisa la conexión y vuelve a intentar.'
        );
      });
    },Promise.resolve());
    var draft=clone(S.draft);
    draft.updatedAt=Date.now(); draft.restEndsAt=S.restEndsAt || null;
    var draftWrite=withTimeout(
      cloudDraftRef.set(draft),
      15000,
      'Firebase no respondió al guardar el entreno en curso. Tus datos locales se conservaron; revisa la conexión y vuelve a intentar.'
    );
    return Promise.all([profileWrite,sessionsWrite,draftWrite]);
  },
  startDb:function(db, id){
    setStorageScope(id);
    S.kind = 'db';
    Store.ref = db.doc('data/users/'+id+'/profile');
    Store.col = Store.ref.collection('sessions');
    var gotP = false, gotS = false;
    var done = function(){ if(gotP && gotS){ S.ready = true; createAutoBackup(); render(); } };
    var fail = function(){ toast('No se pudo conectar con tu cuenta. Uso este navegador.'); Store.startLocal(); };
    Store.ref.onSnapshot(function(snap){
      if(!(profDirty || profBusy)) S.profile = normProfile(snap.exists ? snap.data() : null);
      gotP = true; done();
    }, fail);
    Store.col.onSnapshot(function(snap){
      S.sessions = snap.docs.map(function(d){ return clone(d.data()); });
      gotS = true; done();
    }, fail);
  },
  saveLocal:function(){
    try {
      localStorage.setItem(LK, JSON.stringify({profile:S.profile, sessions:S.sessions}));
      if(typeof createAutoBackup==='function') createAutoBackup();
      return true;
    } catch(e){
      toast('No se pudo guardar en este navegador');
      return false;
    }
  },
  saveProfile:function(){
    var savedLocally=Store.saveLocal();
    if(!['db','cloud'].includes(S.kind)) return savedLocally;
    if(!savedLocally) console.warn('El perfil no pudo guardarse localmente; se intentará guardar en la nube');
    profDirty = true; clearTimeout(profTimer); profTimer = setTimeout(function(){ Store.flush().catch(function(){}); }, 350);
    return true;
  },
  saveProfileNow:function(){
    if(!['db','cloud'].includes(S.kind)){
      return Store.saveLocal() ? Promise.resolve() : Promise.reject(new Error('No se pudo guardar el perfil en este navegador'));
    }
    var savedLocally=Store.saveLocal();
    profDirty=true; clearTimeout(profTimer);
    return Store.flush().then(function(){
      if(!savedLocally) console.warn('El perfil se guardó en la nube, pero no se pudo guardar localmente');
    });
  },
  flush:function(){
    if(profBusy) return new Promise(function(resolve,reject){
      profTimer=setTimeout(function(){ Store.flush().then(resolve,reject); },200);
    });
    if(!profDirty) return Promise.resolve();
    profDirty = false; profBusy = true;
    var ref=Store.ref, profile=clone(S.profile);
    return ref.set(profile).then(function(){
      profBusy = false;
      if(profDirty) profTimer = setTimeout(function(){ Store.flush().catch(function(){}); }, 200);
    }).catch(function(error){
      profBusy = false;
      profDirty = true;
      toast('No se pudieron guardar los cambios; se reintentará');
      profTimer = setTimeout(function(){ Store.flush().catch(function(){}); }, 5000);
      throw error;
    });
  },
  saveSession:function(s){
    s=stampSession(s);
    if(!['db','cloud'].includes(S.kind)){
      var exists = S.sessions.some(function(item){ return item.id === s.id; });
      var sessions = exists ? S.sessions.map(function(item){ return item.id === s.id ? s : item; }) : S.sessions.concat([s]);
      try {
        localStorage.setItem(LK, JSON.stringify({profile:S.profile, sessions:sessions}));
        return Promise.resolve(s);
      } catch(e){
        toast('No se pudo guardar el entreno en este navegador');
        return Promise.reject(e);
      }
    }
    if(S.kind==='cloud' && Store.cloudDataStore){
      return Store.cloudDataStore.saveSession(s,S.profile,S.sessions).then(function(result){
        if(!result.synced) toast('Entreno guardado en este dispositivo; sincronización pendiente');
        return s;
      }).catch(function(error){
        console.error('No se pudo guardar localmente el entreno pendiente',error);
        toast('No se pudo guardar el entreno en este dispositivo');
        throw error;
      });
    }
    return Store.col.doc(s.id).set(clone(s)).then(function(){ return s; }).catch(function(error){
      toast('No se pudo guardar el entreno');
      throw error;
    });
  },
  updateSession:function(session, options){
    options=options || {};
    if(['db','cloud'].includes(S.kind)){
      var ref=Store.col.doc(session.id);
      var expected=Number(session.updatedAt)||0;
      var stamped=stampSession(session), written=stamped;
      return Store.firebaseDb.runTransaction(function(transaction){
        return transaction.get(ref).then(function(remote){
          var current=remote.exists ? remote.data() : null;
          var conflict=!options.overwrite && (remote.exists
            ? SobrecargaBackup.hasSessionConflict(current, expected, clientWriterId)
            : SobrecargaBackup.hasSessionConflict(null, expected, clientWriterId, false));
          if(conflict){
            var error=new Error(remote.exists ? 'Otro dispositivo cambió este entreno mientras lo editabas' : 'Este entrenamiento fue borrado en otro dispositivo');
            error.code='session-conflict'; error.remoteSession=current; error.deleted=!remote.exists; throw error;
          }
          written=stamped;
          if(options.overwrite){
            written=Object.assign({}, stamped, {updatedAt:Math.max(Date.now(), Number(current&&current.updatedAt||0)+1), updatedBy:clientWriterId});
          }
          transaction.set(ref,clone(written));
        });
      }).then(function(){ return written; }).catch(function(error){
        toast(error.code==='session-conflict' ? error.message : 'No se pudieron guardar los cambios del entreno');
        throw error;
      });
    }
    session=stampSession(session);
    try {
      var sessions = S.sessions.map(function(item){ return item.id === session.id ? session : item; });
      localStorage.setItem(LK, JSON.stringify({profile:S.profile, sessions:sessions}));
      return Promise.resolve(session);
    } catch(error){
      toast('No se pudo guardar los cambios del entreno');
      return Promise.reject(error);
    }
  },
  deleteSessions:function(ids){
    if(!['db','cloud'].includes(S.kind)) return Promise.resolve();
    var col=Store.col;
    return ids.reduce(function(p, id){ return p.then(function(){ return col.doc(id).delete(); }); }, Promise.resolve())
      .catch(function(error){ toast('No se pudo borrar el entreno: ' + (error && error.message ? error.message : 'error de sincronización')); throw error; });
  },
  replaceAll:function(profile, sessions){
    try { localStorage.setItem(LK, JSON.stringify({profile:profile, sessions:sessions})); }
    catch(e){ return Promise.reject(e); }

    var oldIds = S.sessions.map(function(session){ return session.id; });
    S.profile = profile; S.sessions = sessions;
    if(!['db','cloud'].includes(S.kind)) return Promise.resolve();

    var incomingIds = {};
    sessions.forEach(function(session){ incomingIds[session.id] = true; });
    oldIds = oldIds.filter(function(id){ return !incomingIds[id]; });
    profDirty = false; clearTimeout(profTimer);
    var col=Store.col, ref=Store.ref;
    var withTimeout = function(promise){
      return Promise.race([
        promise,
        new Promise(function(resolve,reject){ setTimeout(function(){ reject(new Error('Firestore no respondió a tiempo')); }, 15000); })
      ]);
    };
    var writes=sessions.reduce(function(p, session){
      return p.then(function(){ return withTimeout(col.doc(session.id).set(clone(session))); });
    }, Promise.resolve());
    return writes.then(function(){
      return withTimeout(ref.set(clone(profile)));
    }).then(function(){
      return oldIds.reduce(function(p, id){
        return p.then(function(){ return withTimeout(col.doc(id).delete()); });
      }, Promise.resolve());
    });
  }
};

/* ---------- motor de sobrecarga progresiva ---------- */
function exById(id){ return S.profile.exercises[id]; }
function exName(id){ var e = exById(id); return e ? e.name : 'Ejercicio eliminado'; }
var Engine = window.SobrecargaEngine;
var effTxt = Engine.effTxt;
var SET_TYPES = {
  normal:'Normal', topset:'Top set', warmup:'Aproximación', backoff:'Back-off',
  dropset:'Drop set', restpause:'Rest-pause'
};
var SPECIAL_SET_TYPES = ['backoff','dropset','restpause'];
var WORK_SET_TYPES = ['normal','topset','backoff','dropset','restpause'];
function specialSetTypes(item){
  return Array.isArray(item && item.specialSets)
    ? item.specialSets.filter(function(type){ return SPECIAL_SET_TYPES.includes(type); }).slice(0,10)
    : [];
}
function setSlot(type, index, item){
  var effort=Number(S.profile.settings.targetRir);
  var slot={id:'slot_'+index,type:type,repsMin:Number(item.min)||8,repsMax:Number(item.max)||12,targetRir:effort,loadPercent:100,progression:false};
  if(type==='warmup'){
    var percents=item.warmupPercents||[];
    slot.loadPercent=Number(percents[index])||defaultWarmupPercent(index);
    slot.repsMin=slot.repsMax=8;
    slot.targetRir=4;
  }else if(type==='normal'||type==='topset'){
    slot.progression=true;
    if(Array.isArray(item.efforts)&&item.efforts[index]!==undefined) slot.targetRir=Number(item.efforts[index]);
  }else if(type==='backoff'){
    slot.loadPercent=90; slot.repsMin=8; slot.repsMax=12;
  }else if(type==='dropset'){
    slot.loadPercent=100; slot.repsMin=8; slot.repsMax=12; slot.stages=3; slot.reductionPercent=20;
  }else if(type==='restpause'){
    slot.repsMin=8; slot.repsMax=12; slot.stages=2;
  }
  return slot;
}
function setPlanFor(item){
  var source=item&&Array.isArray(item.setPlan)?item.setPlan:null;
  if(source&&!source.length) source=null;
  if(!source){
    source=[];
    var warmCount=Math.max(0,Math.min(10,Number(item&&item.warmupSets)||0));
    for(var w=0;w<warmCount;w++) source.push(setSlot('warmup',w,item||{}));
    var setCount=Math.max(0,Math.min(10,Number(item&&item.sets)||0));
    for(var n=0;n<setCount;n++) source.push(setSlot('normal',n,item||{}));
    specialSetTypes(item).forEach(function(type,index){source.push(setSlot(type,index,item||{}));});
  }
  var normalized=source.slice(0,30).map(function(raw,index){
    var type=raw&&WORK_SET_TYPES.concat(['warmup']).includes(raw.type)?raw.type:'normal';
    var slot=setSlot(type,index,item||{});
    slot.id=typeof raw.id==='string'&&raw.id?raw.id:'slot_'+index;
    slot.repsMin=Math.min(60,Math.max(1,Math.round(Number(raw.repsMin)||slot.repsMin)));
    slot.repsMax=Math.min(60,Math.max(slot.repsMin,Math.round(Number(raw.repsMax)||slot.repsMax)));
    slot.targetRir=Math.min(6,Math.max(0,Number.isFinite(Number(raw.targetRir))?Number(raw.targetRir):slot.targetRir));
    slot.loadPercent=Math.min(200,Math.max(1,Number(raw.loadPercent)||slot.loadPercent));
    slot.progression=type!=='warmup'&&raw.progression===true;
    if(type==='dropset'){
      slot.stages=Math.min(6,Math.max(2,Math.round(Number(raw.stages)||3)));
      slot.reductionPercent=Math.min(50,Math.max(1,Number(raw.reductionPercent)||20));
    }
    if(type==='restpause') slot.stages=Math.min(4,Math.max(1,Math.round(Number(raw.stages)||2)));
    return slot;
  });
  if(normalized.some(function(slot){return slot.type!=='warmup';})&&!normalized.some(function(slot){return slot.progression;})){
    normalized.filter(function(slot){return slot.type!=='warmup';})[0].progression=true;
  }
  return normalized;
}
function syncSetPlanConfig(item){
  item.setPlan=setPlanFor(item);
  var work=item.setPlan.filter(function(slot){return slot.type!=='warmup';});
  var progression=work.filter(function(slot){return slot.progression;});
  var basis=progression[0]||work[0];
  item.warmupSets=item.setPlan.filter(function(slot){return slot.type==='warmup';}).length;
  item.sets=progression.length||work.length;
  if(basis){item.min=basis.repsMin;item.max=basis.repsMax;}
  item.specialSets=work.filter(function(slot){return SPECIAL_SET_TYPES.includes(slot.type);}).map(function(slot){return slot.type;});
  item.efforts=progression.map(function(slot){return slot.targetRir;});
}
function setPlanEditorHtml(item, owner, index){
  var slots=setPlanFor(item), mode=S.profile.settings.mode, weightTypes=['normal','topset','warmup','backoff','dropset','restpause'];
  var ownerAttrs=owner==='routine'?'data-plan-owner="routine" data-i="'+index+'"':'data-plan-owner="exercise" data-id="'+esc(item.id)+'"';
  var bulkBasis=slots.filter(function(slot){return slot.type!=='warmup';}).filter(function(slot){return slot.progression;})[0]||
    slots.filter(function(slot){return slot.type!=='warmup';})[0];
  var bulkRange=bulkBasis
    ? '<div class="plan-bulk-range"><div class="fields"><label class="field"><span class="lab">Mínimo de reps</span><input class="txt" type="number" min="1" max="60" step="1" inputmode="numeric" data-plan-bulk-min value="'+bulkBasis.repsMin+'"></label><label class="field"><span class="lab">Máximo de reps</span><input class="txt" type="number" min="1" max="60" step="1" inputmode="numeric" data-plan-bulk-max value="'+bulkBasis.repsMax+'"></label><button class="btn ghost" data-act="plan-apply-reps" '+ownerAttrs+'>Aplicar rango a las series de trabajo</button></div><p class="small muted">Solo cambia las repeticiones de las series de trabajo. Conserva tipo, RIR/RPE, carga, progresión y aproximaciones.</p></div>'
    : '';
  var rows=slots.map(function(slot,slotIndex){
    var attrs=ownerAttrs+' data-slot="'+slotIndex+'"';
    var disclosureKey=(owner==='routine'?'routine-'+item.exId+'-'+index:'exercise-'+item.id)+'-slot-'+(slot.id||slotIndex);
    var typeOptions=Object.keys(SET_TYPES).map(function(type){
      return '<option value="'+type+'"'+(slot.type===type?' selected':'')+'>'+SET_TYPES[type]+'</option>';
    }).join('');
    var effort=mode==='rpe'?10-slot.targetRir:slot.targetRir;
    var controls='<div class="fields">'+
      '<label class="field"><span class="lab">Tipo de serie</span><select class="txt" data-plan-field="type" '+attrs+'>'+typeOptions+'</select></label>'+
      '<label class="field"><span class="lab">Reps mín.</span><input class="txt" inputmode="numeric" data-plan-field="repsMin" '+attrs+' value="'+slot.repsMin+'"></label>'+
      '<label class="field"><span class="lab">Reps máx.</span><input class="txt" inputmode="numeric" data-plan-field="repsMax" '+attrs+' value="'+slot.repsMax+'"></label>'+
      '</div><details class="set-plan-advanced" data-preserve-open="'+esc(disclosureKey)+'"><summary>Opciones avanzadas</summary><div class="fields">'+
      '<label class="field"><span class="lab">Carga · % del peso base</span><input class="txt" inputmode="decimal" data-plan-field="loadPercent" '+attrs+' value="'+slot.loadPercent+'"></label>'+
      (slot.type==='warmup'?'':'<label class="field"><span class="lab">'+(mode==='rpe'?'RPE':'RIR')+' objetivo</span><input class="txt" inputmode="decimal" data-plan-field="targetRir" '+attrs+' value="'+effort+'"></label>')+
      (slot.type==='dropset'?'<label class="field"><span class="lab">Tramos</span><input class="txt" inputmode="numeric" data-plan-field="stages" '+attrs+' value="'+slot.stages+'"></label><label class="field"><span class="lab">Reducción por tramo · %</span><input class="txt" inputmode="decimal" data-plan-field="reductionPercent" '+attrs+' value="'+slot.reductionPercent+'"></label>':'')+
      (slot.type==='restpause'?'<label class="field"><span class="lab">Bloques de rest-pause</span><input class="txt" inputmode="numeric" data-plan-field="stages" '+attrs+' value="'+slot.stages+'"></label>':'')+
      (slot.type==='warmup'?'':'<label class="secondary-muscle-option"><input type="checkbox" data-plan-field="progression" '+attrs+(slot.progression?' checked':'')+'> <span>Esta serie guía la progresión</span></label>')+
      '</div></details>';
    return '<div class="set-plan-slot"><div class="card-head"><strong>'+ (slotIndex+1)+'. '+esc(SET_TYPES[slot.type])+(slot.type==='dropset'?' · '+slot.stages+' tramos':'')+'</strong><div class="it-tools">'+
      '<button class="mini" data-act="plan-up" '+attrs+(slotIndex===0?' disabled':'')+' aria-label="Mover serie arriba">↑</button>'+
      '<button class="mini" data-act="plan-down" '+attrs+(slotIndex===slots.length-1?' disabled':'')+' aria-label="Mover serie abajo">↓</button>'+
      '<button class="mini" data-act="plan-remove" '+attrs+(slots.length<=1?' disabled':'')+' aria-label="Quitar serie">×</button></div></div>'+controls+'</div>';
  }).join('');
  var options=weightTypes.map(function(type){return '<option value="'+type+'">'+SET_TYPES[type]+'</option>';}).join('');
  return '<fieldset class="field set-plan-editor"><legend class="lab">Secuencia de series</legend><p class="small muted">Cada fila es una serie de trabajo; solo las marcadas guían la progresión. Las aproximaciones no cuentan. Puedes ordenarlas y configurar objetivos propios.</p>'+bulkRange+
    rows+'<label class="field"><span class="lab">Añadir serie</span><select class="txt" data-plan-add '+ownerAttrs+'><option value="">Elegir tipo…</option>'+options+'</select></label></fieldset>';
}
function planSetRows(item, plan){
  var slots=setPlanFor(item), rows=[], warmIndex=0;
  slots.forEach(function(slot){
    if(slot.type==='warmup'){
      var cfg=warmupSettings(item);
      var warm=newRow(cfg.warmupMode==='manual'?'':warmupWeight(plan&&plan.nextW,slot.loadPercent,cfg.warmupStep),item.unilateral);
      warm.type='warmup';warm.targetMin=slot.repsMin;warm.targetMax=slot.repsMax;warm.slotId=slot.id;
      rows.push(warm);warmIndex++;return;
    }
    var stages=slot.type==='dropset'?slot.stages:1;
    for(var stage=0;stage<stages;stage++){
      var percent=slot.loadPercent*(slot.type==='dropset'?Math.pow(1-slot.reductionPercent/100,stage):1);
      var rawLoad=plan&&Number.isFinite(Number(plan.nextW))?Number(plan.nextW)*percent/100:null;
      var load=rawLoad===null?null:Math.floor((rawLoad+1e-9)/exerciseLoadStep(item))*exerciseLoadStep(item);
      var row=plannedRow(plan,item.unilateral,load===null?null:Math.round(load*100)/100);
      row.type=slot.type;row.progression=slot.progression;row.targetMin=slot.repsMin;row.targetMax=slot.repsMax;
      row.targetRir=slot.targetRir;row.loadPercent=percent;row.slotId=slot.id;
      if(slot.type==='dropset') row.stage=stage+1;
      if(slot.type==='restpause') row.stage=stage+1;
      rows.push(row);
    }
  });
  return rows;
}
var CSV_TYPE_ALIASES={
  drop:'dropset', 'drop set':'dropset', 'back-off':'backoff', 'rest-pause':'restpause',
  'rest pause':'restpause', 'top set':'topset', topset:'topset',
  aproximacion:'warmup', 'warm-up':'warmup', failure:'normal'
};
function csvSetType(value){ return SobrecargaBackup.csvSetType(value, SET_TYPES, CSV_TYPE_ALIASES); }
function setType(s){
  return s && Object.prototype.hasOwnProperty.call(SET_TYPES, s.type) ? s.type : (s && s.warm ? 'warmup' : 'normal');
}
function countsForProgress(s){
  return s&&typeof s.progression==='boolean'?s.progression:setType(s)==='normal';
}
function isWorkSet(s){ return setType(s)!=='warmup'; }
function restSecondsFor(row){
  return setType(row) === 'warmup'
    ? Number(S.profile.settings.warmupRestSeconds) || 0
    : Number(S.profile.settings.restSeconds) || 90;
}
function autoRestEligible(row){ return ['normal','topset','warmup','backoff','dropset','restpause'].includes(setType(row)); }
function rowComplete(row, unilateral){
  if(unilateral){
    var sides = ensureRowMode(row, true);
    return ['right','left'].every(function(side){ return validWeight(sides[side].w) && validReps(sides[side].r); });
  }
  return validWeight(row.w) && validReps(row.r);
}
function draftValidationIssues(){
  var issues=[];
  S.draft.entries.forEach(function(entry){
    var exercise=effEx(entry), unilateral=!!exercise.unilateral;
    (entry.rows||[]).forEach(function(row,index){
      var values=unilateral
        ? ['right','left'].map(function(side){return row[side]||{};})
        : [row];
      values.forEach(function(value){
        var hasInput=[value.w,value.r,value.rir].some(function(item){return item!==undefined&&item!==null&&String(item).trim()!=='';});
        if(!hasInput) return;
        var weight= num(value.w), reps=num(value.r), effort=value.rir;
        if(weight===null||!validWeight(weight)||reps===null||!Number.isInteger(reps)||!validReps(reps)||
          (effort!==undefined&&effort!==null&&String(effort).trim()!==''&&(!Number.isFinite(Number(effort))||Number(effort)<0||Number(effort)>10))){
          if(issues.length<3) issues.push(exercise.name+' · serie '+(index+1));
        }
      });
    });
  });
  return issues;
}
/* ejercicio efectivo: ajustes base + ajustes propios de la rutina (solo en esa rutina) */
function effEx(en){ return Object.assign({}, exById(en.exId), en.cfg || {}); }
var effortTarget = Engine.effortTarget;
var tgtText = Engine.targetText;
function entriesFor(exId){
  return S.sessions.filter(function(s){ return s.entries.some(function(e){ return e.exId === exId; }); })
    .sort(function(a,b){ return a.date === b.date ? (a.ts||0)-(b.ts||0) : (a.date < b.date ? -1 : 1); })
    .map(function(s){
      var sets = [];
      s.entries.filter(function(e){ return e.exId === exId; }).forEach(function(e){ sets = sets.concat(e.sets); });
      return {date:s.date, sets:sets};
    });
}
function mean(a){ return a.reduce(function(x,y){ return x+y; }, 0) / a.length; }

var analyzeCore = Engine.analyzeCore;
var analyze = Engine.analyze;
function planFor(ex){
  var hist = entriesFor(ex.id);
  if(!hist.length) return {status:'nuevo'};
  var last = hist[hist.length-1], prev = hist[hist.length-2];
  var a = analyze(ex, effectiveSetsFor(ex, last.sets, last.date), prev ? effectiveSetsFor(ex, prev.sets, prev.date) : null, S.profile.settings, {history:hist, currentDate:iso(new Date())});
  if(!a) return {status:'nuevo'};
  a.last = last;
  return a;
}
function e1rm(set){
  var tr = S.profile.settings.targetRir;
  return set.w * (1 + (set.r + (set.rir === null || set.rir === undefined ? tr : set.rir)) / 30);
}
function estimatedEx1rm(ex, sets){
  var working = sets.filter(function(s){ return countsForProgress(s) && validWeight(s.w) && s.r > 0; });
  if(!ex.unilateral) return working.length ? Math.max.apply(null, working.map(e1rm)) : null;
  var right = working.filter(function(s){ return s.side === 'right'; });
  var left = working.filter(function(s){ return s.side === 'left'; });
  if(!right.length || !left.length) return null;
  return Math.min(Math.max.apply(null, right.map(e1rm)), Math.max.apply(null, left.map(e1rm)));
}
function personalRecords(ex){
  var records = {weight:null, reps:null, estimated:null};
  S.sessions.forEach(function(session){
    session.entries.filter(function(entry){ return entry.exId === ex.id; }).forEach(function(entry){
      var sets = effectiveSetsFor(ex, entry.sets, session.date);
      sets.filter(function(set){ return countsForProgress(set) && validWeight(set.w) && Number(set.r) > 0; }).forEach(function(set){
        var weight = Number(set.w), reps = Number(set.r);
        if(!records.weight || weight > records.weight.value) records.weight = {value:weight, date:session.date};
        if(!records.reps || reps > records.reps.value) records.reps = {value:reps, date:session.date};
      });
      var estimated = estimatedEx1rm(ex, sets);
      if(estimated !== null && (!records.estimated || estimated > records.estimated.value)) records.estimated = {value:estimated, date:session.date};
    });
  });
  return records;
}
function isObject(value){ return value !== null && typeof value === 'object' && !Array.isArray(value); }
function stampSession(session){
  return SobrecargaBackup.stampSession(session, clientWriterId, Date.now());
}
function validBackup(data){
  if(!isObject(data) || !isObject(data.profile) || !Array.isArray(data.sessions)) return false;
  var profile = data.profile;
  if((profile.settings !== undefined && !isObject(profile.settings)) || !isObject(profile.exercises || {}) ||
  !isObject(profile.routines || {}) || !isObject(profile.programs || {}) || !isObject(profile.goals || {}) ||
  (profile.measurements !== undefined && !Array.isArray(profile.measurements))) return false;
  var validNumber = function(value){ return typeof value === 'number' && isFinite(value); };
  var validPositiveNumber = function(value){ return validNumber(value) && value >= 0; };
  var validDate = function(value){
    if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parsed = parseISO(value);
    return !isNaN(parsed.getTime()) && iso(parsed) === value;
  };
  if(profile.settings && profile.settings.mode && !['rir','rpe'].includes(profile.settings.mode)) return false;
  if(profile.settings && profile.settings.targetRir !== undefined && !validNumber(profile.settings.targetRir)) return false;
  if(profile.settings && profile.settings.plateProfiles !== undefined && (!Array.isArray(profile.settings.plateProfiles)||profile.settings.plateProfiles.length>20||
    !profile.settings.plateProfiles.every(function(profileItem,index,all){
      return isObject(profileItem)&&typeof profileItem.id==='string'&&profileItem.id&&typeof profileItem.name==='string'&&profileItem.name.trim().length>0&&profileItem.name.length<=50&&
        !all.slice(0,index).some(function(previous){return previous.id===profileItem.id;})&&Array.isArray(profileItem.plates)&&profileItem.plates.length<=30&&
        profileItem.plates.every(function(weight){return validNumber(weight)&&weight>0&&weight<=100;});
    }))) return false;
  if(profile.settings && profile.settings.loadingTools !== undefined && (!Array.isArray(profile.settings.loadingTools) || profile.settings.loadingTools.length>10 ||
    !profile.settings.loadingTools.every(function(tool){return isObject(tool)&&typeof tool.id==='string'&&typeof tool.name==='string'&&tool.name.trim().length>0&&tool.name.length<=50&&
      (tool.category===undefined||(typeof tool.category==='string'&&tool.category.trim().length<=40))&&
      ['bar','independent'].includes(tool.type)&&(tool.baseWeight===null||(validNumber(tool.baseWeight)&&tool.baseWeight>=0&&tool.baseWeight<=1000))&&Array.isArray(tool.plates)&&tool.plates.length<=30&&
      tool.plates.every(function(weight){return validNumber(weight)&&weight>0&&weight<=100;})&&
      (tool.plateProfileId===undefined||(typeof tool.plateProfileId==='string'&&profile.settings.plateProfiles&&profile.settings.plateProfiles.some(function(profileItem){return profileItem.id===tool.plateProfileId;})));}))) return false;
  var validWarmupConfig = function(item){
    return (item.warmupMode === undefined || ['auto','manual'].includes(item.warmupMode)) &&
      (item.warmupStep === undefined || (validNumber(item.warmupStep) && item.warmupStep > 0)) &&
      (item.warmupPercents === undefined || (Array.isArray(item.warmupPercents) &&
        item.warmupPercents.every(function(percent){ return validNumber(percent) && percent >= 1 && percent <= 100; }))) &&
      (item.loadStep === undefined || (validNumber(item.loadStep) && item.loadStep > 0)) &&
      (item.bodyweightPercent === undefined || (validNumber(item.bodyweightPercent) && item.bodyweightPercent >= 0 && item.bodyweightPercent <= 100)) &&
      (item.muscle === undefined || Object.prototype.hasOwnProperty.call(MUSCLES, LEGACY_MUSCLE_IDS[item.muscle] || item.muscle));
  };
  var validSpecialSets = function(item){
    return item.specialSets === undefined || (Array.isArray(item.specialSets) && item.specialSets.length <= 10 &&
      item.specialSets.every(function(type){ return SPECIAL_SET_TYPES.includes(type); }));
  };
  var exerciseIds = Object.keys(profile.exercises || {});
  for(var i=0;i<exerciseIds.length;i++){
    var ex = profile.exercises[exerciseIds[i]];
    if(!isObject(ex) || typeof ex.name !== 'string' || !validNumber(ex.sets) || !validNumber(ex.min) || !validNumber(ex.max) || !validNumber(ex.inc) ||
      (ex.warmupSets !== undefined && !validNumber(ex.warmupSets)) || !validWarmupConfig(ex) || !validSpecialSets(ex) ||
      (ex.loadMode !== undefined && !['external','bodyweight'].includes(ex.loadMode)) ||
      (ex.equipment !== undefined && !Object.prototype.hasOwnProperty.call(EQUIPMENT_TYPES,ex.equipment)) ||
      (ex.substitutions !== undefined && (!Array.isArray(ex.substitutions) || !ex.substitutions.every(function(id){return typeof id==='string';})) ) ||
      (ex.secondaryMuscles !== undefined && (!Array.isArray(ex.secondaryMuscles) || !ex.secondaryMuscles.every(function(id){ var normalizedId=LEGACY_MUSCLE_IDS[id] || id; return MUSCLES[normalizedId] && normalizedId !== 'unassigned' && normalizedId !== (LEGACY_MUSCLE_IDS[ex.muscle] || ex.muscle); })))) return false;
  }
  var routineIds = Object.keys(profile.routines || {});
  for(var j=0;j<routineIds.length;j++){
    var routine = profile.routines[routineIds[j]];
    if(!isObject(routine) || typeof routine.name !== 'string' || !Array.isArray(routine.items)) return false;
    if(!routine.items.every(function(item){
      return isObject(item) && typeof item.exId === 'string' && validNumber(item.sets) &&
        validNumber(item.min) && validNumber(item.max) && validNumber(item.inc) &&
        (item.warmupSets === undefined || validNumber(item.warmupSets)) &&
        (item.efforts === undefined || Array.isArray(item.efforts)) && validWarmupConfig(item) && validSpecialSets(item);
    })) return false;
  }
  var programIds = Object.keys(profile.programs || {});
  for(var p=0;p<programIds.length;p++){
    var program = profile.programs[programIds[p]];
    if(!isObject(program) || typeof program.name !== 'string') return false;
  }
  var goalIds = Object.keys(profile.goals || {});
  for(var g=0;g<goalIds.length;g++){
    var goal=profile.goals[goalIds[g]];
    if(!isObject(goal) || typeof goal.id !== 'string' || typeof goal.name !== 'string' ||
      !(validNumber(goal.target) && goal.target > 0) || !validNumber(goal.start) ||
      (goal.exerciseId !== null && goal.exerciseId !== undefined && typeof goal.exerciseId !== 'string')) return false;
  }
  if(profile.measurements && !profile.measurements.every(function(measurement){
    return isObject(measurement) && typeof measurement.id === 'string' && validDate(measurement.date) &&
      isObject(measurement.values || {}) && Object.keys(measurement.values || {}).every(function(key){ return validPositiveNumber(measurement.values[key]); }) &&
      (measurement.notes === undefined || typeof measurement.notes === 'string');
  })) return false;
  var sessionIds = {};
  return data.sessions.every(function(session){
    if(!isObject(session) || typeof session.id !== 'string' || !validDate(session.date) || !Array.isArray(session.entries)) return false;
    if(session.durationMs !== undefined && !validPositiveNumber(session.durationMs)) return false;
    if(['ts','startedAt','finishedAt'].some(function(field){
      return session[field] !== undefined && !validPositiveNumber(session[field]);
    })) return false;
    if(sessionIds[session.id]) return false;
    sessionIds[session.id] = true;
    return session.entries.every(function(entry){
      return isObject(entry) && typeof entry.exId === 'string' && Array.isArray(entry.sets) &&
        entry.sets.every(function(set){
          return isObject(set) && validPositiveNumber(set.w) && set.w <= MAX_WEIGHT_KG &&
            validPositiveNumber(set.r) && set.r <= MAX_REPS &&
            (set.rir === undefined || set.rir === null || validNumber(set.rir)) &&
            (set.type === undefined || Object.prototype.hasOwnProperty.call(SET_TYPES, set.type)) &&
            (set.restMs === undefined || validPositiveNumber(set.restMs));
        });
    });
  });
}
function downloadBackup(){
  var exportScope=storageScopeGeneration, exportKey=BACKUP_EXPORT_KEY;
  var payload = SobrecargaBackup.serializeBackup({format:'sobrecarga-backup', version:1, profile:S.profile, sessions:S.sessions}, 2);
  use('downloads').then(function(downloads){
    if(downloads) return downloads.save({filename:'sobrecarga-respaldo-' + iso(new Date()) + '.json', data:payload});
    var url = URL.createObjectURL(new Blob([payload], {type:'application/json'}));
    var link = document.createElement('a');
    link.href = url; link.download = 'sobrecarga-respaldo-' + iso(new Date()) + '.json';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  }).then(function(){
    if(!isCurrentStorageScope(exportScope)) return;
    try { localStorage.setItem(exportKey,JSON.stringify({requestedAt:Date.now(),sessionCount:S.sessions.length})); }
    catch(error){ console.warn('No se pudo guardar la fecha de exportación del respaldo',error); }
    render(); toast('Descarga del respaldo iniciada; comprueba que el archivo se haya guardado');
  })
    .catch(function(e){ if(!e || e.code !== 'declined') toast('No se pudo descargar el respaldo'); });
}
function restoreBackup(){
  if(!S.pendingImport) return;
  if(S.cloudUser && S.kind==='cloud' && !S.ready){
    toast('Espera a que termine de cargar la cuenta antes de restaurar el respaldo');
    return;
  }
  var data = S.pendingImport;
  var restoreScope=storageScopeGeneration;
  var merged=mergeBackupData(S.profile,S.sessions,normProfile(data.profile),data.sessions);
  var addedSessions=merged.sessions.length-S.sessions.length;
  var pending = Store.replaceAll(merged.profile, merged.sessions);
  S.pendingImport = null; S.confirm = null; S.justSaved = null;
  render(); toast('Restaurando respaldo…');
  pending.then(function(){
    if(!isCurrentStorageScope(restoreScope)) return;
    createAutoBackup();
    render();
    toast('Respaldo restaurado'+(['db','cloud'].includes(S.kind)?' con tu cuenta':'')+': '+addedSessions+' entreno'+(addedSessions===1?' nuevo':'s nuevos')+' agregado'+(addedSessions===1?'':'s'));
  }).catch(function(error){
    if(!isCurrentStorageScope(restoreScope)) return;
    toast('Respaldo combinado aquí, pero no pudo sincronizarse' + (error && error.message ? ': ' + error.message : ''));
  });
}
var MAX_CSV_IMPORT_BYTES=5*1024*1024;
var MAX_CSV_IMPORT_ROWS=100000;
function lyftaWorkSetCount(entry){
  var count=0,pairs=Object.create(null);
  (entry.sets||[]).forEach(function(set){
    if(set.type==='warmup')return;
    if((set.side==='left'||set.side==='right')&&Number.isInteger(set.pair)){
      var pair=pairs[set.pair]||(pairs[set.pair]={});
      pair[set.side]=true;
      return;
    }
    count++;
  });
  Object.keys(pairs).forEach(function(pairId){
    if(pairs[pairId].left&&pairs[pairId].right)count++;
  });
  return count;
}
function csvCell(value){ return Csv.csvCell(value); }
function csvImportProgressLabel(progress){
  if(!progress)return '';
  if(progress.phase==='reading'){
    return progress.total>0?'Leyendo archivo CSV: '+Math.round(progress.loaded/progress.total*100)+'%':'Leyendo archivo CSV…';
  }
  if(progress.phase==='processing')return 'Analizando el archivo CSV…';
  if(progress.phase==='saving')return 'Guardando entrenos en tu cuenta: '+progress.completed+' de '+progress.total+'…';
  if(progress.phase==='rollback')return 'Revirtiendo la importación incompleta…';
  if(progress.phase==='error')return progress.message||'No se pudo procesar el archivo CSV.';
  return '';
}
function updateCsvImportProgress(progress){
  S.csvImportProgress=progress?Object.assign({},progress,{label:csvImportProgressLabel(progress)}):null;
  var status=$('[data-csv-import-progress]');
  if(!status)return;
  var label=status.querySelector('[data-csv-import-progress-label]');
  var bar=status.querySelector('progress');
  if(label)label.textContent=S.csvImportProgress?S.csvImportProgress.label:'';
  status.hidden=!S.csvImportProgress;
  if(bar){
    bar.hidden=!S.csvImportProgress||S.csvImportProgress.phase==='error';
    if(S.csvImportProgress&&S.csvImportProgress.phase==='reading'&&S.csvImportProgress.total>0){
      bar.value=Math.round(S.csvImportProgress.loaded/S.csvImportProgress.total*100);
    }else if(S.csvImportProgress&&S.csvImportProgress.phase==='saving'&&S.csvImportProgress.total>0){
      bar.value=Math.round(S.csvImportProgress.completed/S.csvImportProgress.total*100);
    }else{
      bar.removeAttribute('value');
    }
  }
}
function downloadSessionsCsv(format,weightUnit){
  var csv,filename;
  if(format==='lyfta'){
    csv=Csv.exportLyfta(S.sessions,function(id){var exercise=exById(id);return exercise?exercise.name:id;},weightUnit);
    filename='sobrecarga-para-lyfta-'+iso(new Date())+'.csv';
  }else{
    var rows=[['fecha','ejercicio','tipo','peso_kg','repeticiones','esfuerzo','serie','duracion_min','lado','ronda','sesion_id','rutina','inicio_ms','duracion_ms']];
    S.sessions.slice().sort(function(a,b){return a.date.localeCompare(b.date)||a.ts-b.ts;}).forEach(function(session){
      session.entries.forEach(function(entry){
        var exercise=exById(entry.exId);
        entry.sets.forEach(function(set,index){
          rows.push([session.date,exercise?exercise.name:entry.exId,setType(set),set.w,set.r,set.rir,
            index+1,Math.max(0,Math.round((Number(session.durationMs)||0)/60000)),set.side||'',
            set.pair===undefined?'':Number(set.pair)+1,session.id,session.routineName||'',Number(session.startedAt)||'',
            Number(session.durationMs)||0]);
        });
      });
    });
    csv='\ufeff'+rows.map(function(row){return row.map(csvCell).join(',');}).join('\n');
    filename='sobrecarga-entrenos-'+iso(new Date())+'.csv';
  }
  var blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
  var url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);
  toast('CSV preparado para '+(format==='lyfta'?'Lyfta':'Sobrecarga'));
}
function parseCsv(text,maxRows){return Csv.parse(text,maxRows);}
function exportRoutine(routine){
  var exercises={};
  routine.items.forEach(function(item){
    var exercise=exById(item.exId);
    if(exercise && !exercises[item.exId]) exercises[item.exId]={name:exercise.name,muscle:muscleId(exercise),unilateral:!!exercise.unilateral};
  });
  var payload={format:'sobrecarga-routine',version:1,name:routine.name,items:routine.items,exercises:exercises};
  var url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
  var link=document.createElement('a'); link.href=url; link.download='rutina-'+routine.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.json';
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(function(){ URL.revokeObjectURL(url); },1000); toast('Rutina exportada');
}
function importRoutine(payload){
  if(!payload || payload.format!=='sobrecarga-routine' || !Array.isArray(payload.items) || !isObject(payload.exercises)) throw new Error('invalid routine');
  var oldToNew={};
  Object.keys(payload.exercises).forEach(function(oldId){
    var info=payload.exercises[oldId], existing=Object.keys(S.profile.exercises).map(function(id){ return S.profile.exercises[id]; }).find(function(e){ return e.name.toLowerCase()===(info.name||'').toLowerCase(); });
    var exercise=existing || {id:uid('ex'),name:String(info.name||'Ejercicio'),sets:3,min:1,max:20,inc:2.5,muscle:info.muscle||'unassigned',unilateral:!!info.unilateral};
    if(!existing) S.profile.exercises[exercise.id]=exercise; oldToNew[oldId]=exercise.id;
  });
  var id=uid('rut');
  S.profile.routines[id]={id:id,name:String(payload.name||'Rutina compartida'),items:payload.items.map(function(item){ item=clone(item); item.exId=oldToNew[item.exId]||item.exId; return item; }),programId:''};
  Store.saveProfile(); S.selectedRoutine=id; S.librarySection='rutinas'; S.tab='rutinas'; render(); toast('Rutina importada');
}
function ownCsvSessions(records){
  var groups=Object.create(null),skippedRows=0,setCount=0;
  records.forEach(function(record){
    var date=String(record.fecha||record.date||'').trim(),name=String(record.ejercicio||record.exercise||'').trim();
    var weightKg=num(record.peso_kg||record.peso),weightLb=num(record.peso_lb||record.weight_lb);
    var weight=weightKg!==null?weightKg:(weightLb!==null?weightLb*KG_PER_LB:num(record.weight));
    var reps=num(record.repeticiones||record.reps);
    if(!validDate(date)||!name||!validWeight(weight)||!validReps(reps)){skippedRows++;return;}
    var title=String(record.rutina||record.routine||record.title||'').trim();
    var id=String(record.sesion_id||record.session_id||record.entreno_id||'').trim();
    var key=id?'id:'+id:'date:'+date,group=groups[key];
    if(!group){
      var durationRaw=record.duracion_ms||record.duration_ms;
      var durationValue=durationRaw!==''?num(durationRaw):null;
      var minutes=num(record.duracion_min||record.duration_min||record.duration);
      var startRaw=num(record.inicio_ms||record.started_at_ms);
      group=groups[key]={title:title,date:date,startedAt:startRaw&&startRaw>0?Math.round(startRaw):(new Date(date+'T12:00:00')).getTime(),
        durationMs:durationValue!==null&&durationValue>=0?Math.round(durationValue):(Number.isFinite(minutes)&&minutes>=0?Math.round(minutes*60000):3600000),
        entries:[],entryByName:Object.create(null)};
    }
    var entryKey=name.toLocaleLowerCase(),entry=group.entryByName[entryKey];
    if(!entry){entry={name:name,sets:[],unilateral:false,sideCounts:{left:0,right:0}};group.entryByName[entryKey]=entry;group.entries.push(entry);}
    var effort=num(record.esfuerzo||record.rir||record.effort);
    var importedSet={w:weight,r:reps,rir:Number.isFinite(effort)?effort:null,type:csvSetType(record.tipo||record.type)};
    var side=String(record.lado||record.side||'').trim().toLowerCase();
    if(['derecha','der','right','d'].includes(side)){importedSet.side='right';entry.unilateral=true;}
    else if(['izquierda','izq','left','i','l'].includes(side)){importedSet.side='left';entry.unilateral=true;}
    var pair=num(record.ronda||record.round||record.pair);
    if(Number.isFinite(pair)&&pair>=0)importedSet.pair=Math.max(0,Math.floor(pair)-1);
    else if(importedSet.side)importedSet.pair=entry.sideCounts[importedSet.side]++;
    entry.sets.push(importedSet);setCount++;
  });
  var sessions=Object.keys(groups).map(function(key){
    var group=groups[key];
    group.entries.forEach(function(entry){delete entry.sideCounts;});
    delete group.entryByName;
    return group;
  });
  return {sessions:sessions,skippedRows:skippedRows,setCount:setCount,unmappedTypes:{},approximatedTypes:{},source:'sobrecarga'};
}
function prepareCsvImport(text,source,weightUnit){
  if(!['sobrecarga','lyfta'].includes(source))throw new Error('Origen CSV no válido');
  var parsed=source==='lyfta'?Csv.parseLyfta(text,weightUnit,MAX_CSV_IMPORT_ROWS):ownCsvSessions(parseCsv(text,MAX_CSV_IMPORT_ROWS));
  if(!parsed.sessions.length)throw new Error('No se encontraron filas de entrenamiento válidas');
  var nextProfile=clone(S.profile),exerciseIds=Object.keys(nextProfile.exercises),newExerciseCount=0;
  var historicalSetCounts=Object.create(null),unassignedMuscles=Object.create(null),unknownEquipment=Object.create(null);
  var importExerciseName=function(name){
    var value=String(name||'').trim();
    return source==='lyfta'?value.replace(/\s*\([^()]*\)\s*$/,'').trim()||value:value;
  };
  var findExercise=function(name){
    var sourceName=String(name||'').trim(),exerciseName=importExerciseName(sourceName);
    var normalizedName=normalizeExerciseAlias(exerciseName),catalogMatch=catalogExerciseMatch(exerciseName);
    var defaults=catalogExerciseDefaults(exerciseName)||catalogExerciseDefaults(sourceName);
    if(source==='lyfta'&&sourceName!==exerciseName){
      var sourceDefaults=catalogExerciseDefaults(sourceName);
      if(defaults&&sourceDefaults&&sourceDefaults.equipment&&sourceDefaults.equipment!=='other'){
        defaults=Object.assign({},defaults,{equipment:sourceDefaults.equipment});
      }
    }
    var id=exerciseIds.find(function(exerciseId){
      var existing=nextProfile.exercises[exerciseId];
      var existingName=importExerciseName(existing.name),existingMatch=catalogExerciseMatch(existingName);
      return normalizeExerciseAlias(existingName)===normalizedName||
        (catalogMatch&&(existing.catalogId===catalogMatch.id||(existingMatch&&existingMatch.id===catalogMatch.id)));
    });
    if(id){
      var existing=nextProfile.exercises[id];
      if(defaults){
        if(existing.muscle==='unassigned'&&defaults.muscle&&defaults.muscle!=='unassigned'){
          existing.muscle=defaults.muscle;
          if(Array.isArray(defaults.secondaryMuscles))existing.secondaryMuscles=defaults.secondaryMuscles.slice();
          if(defaults.muscleMapping)existing.muscleMapping=defaults.muscleMapping;
        }
        if(existing.equipment==='other'&&defaults.equipment&&defaults.equipment!=='other'){
          existing.equipment=defaults.equipment;
        }
        if(Number(existing.min)===1&&Number(existing.max)===20){
          existing.min=defaults.min;existing.max=defaults.max;
        }
        if(!existing.catalogId&&defaults.catalogId)existing.catalogId=defaults.catalogId;
      }
      return existing;
    }
    var exercise=Object.assign({id:uid('ex'),name:exerciseName,sets:3,min:8,max:12,inc:2.5,muscle:'unassigned'},defaults||{});
    nextProfile.exercises[exercise.id]=exercise;exerciseIds.push(exercise.id);newExerciseCount++;
    return exercise;
  };
  var importedSessions=[],duplicateCount=0;
  parsed.sessions.forEach(function(sourceSession){
    var sessionWorkCounts=Object.create(null);
    var entries=sourceSession.entries.map(function(sourceEntry){
      var exercise=findExercise(sourceEntry.name);
      if(source==='lyfta'){
        var workSetCount=lyftaWorkSetCount(sourceEntry);
        if(workSetCount)sessionWorkCounts[exercise.id]=(sessionWorkCounts[exercise.id]||0)+workSetCount;
        if(muscleId(exercise)==='unassigned')unassignedMuscles[sourceEntry.name]=true;
        if(exerciseEquipment(exercise)==='other')unknownEquipment[sourceEntry.name]=true;
      }
      return {exId:exercise.id,sets:sourceEntry.sets.map(function(set){return Object.assign({},set);}),
        unilateral:!!exercise.unilateral||!!sourceEntry.unilateral||SobrecargaEngine.isUnilateralEntry(sourceEntry)};
    });
    Object.keys(sessionWorkCounts).forEach(function(exerciseId){
      var count=sessionWorkCounts[exerciseId],byCount=historicalSetCounts[exerciseId]||(historicalSetCounts[exerciseId]=Object.create(null));
      var sample=byCount[count]||(byCount[count]={sessions:0,lastSession:0});
      sample.sessions++;
      sample.lastSession=Math.max(sample.lastSession,Number(sourceSession.startedAt)||0);
    });
    var signature=SobrecargaBackup.csvSessionSignature(entries),title=sourceSession.title||'';
    var duplicate=S.sessions.some(function(session){
      return session.date===sourceSession.date&&(session.routineName||'')===title&&
        SobrecargaBackup.csvSessionSignature(session.entries)===signature&&
        (!session.startedAt||session.startedAt===sourceSession.startedAt);
    });
    if(duplicate){duplicateCount++;return;}
    var startedAt=sourceSession.startedAt,durationMs=sourceSession.durationMs;
    var session={id:uid('ses'),date:sourceSession.date,ts:startedAt+durationMs,startedAt:startedAt,
      finishedAt:startedAt+durationMs,durationMs:durationMs,entries:entries,csvImport:true};
    if(title)session.routineName=title;
    importedSessions.push(session);
  });
  if(source==='lyfta'){
    Object.keys(historicalSetCounts).forEach(function(exerciseId){
      var exercise=nextProfile.exercises[exerciseId],counts=historicalSetCounts[exerciseId],bestCount=0,bestSample=null;
      Object.keys(counts).forEach(function(countText){
        var count=Number(countText),sample=counts[countText];
        if(!bestSample||sample.sessions>bestSample.sessions||
          (sample.sessions===bestSample.sessions&&(sample.lastSession>bestSample.lastSession||
            (sample.lastSession===bestSample.lastSession&&count>bestCount)))){
          bestCount=count;bestSample=sample;
        }
      });
      if(exercise&&bestCount&&!Array.isArray(exercise.setPlan)&&!Number(exercise.warmupSets)&&!specialSetTypes(exercise).length){
        exercise.sets=Math.min(10,bestCount);
      }
    });
  }
  var unassignedMuscleNames=Object.keys(unassignedMuscles).sort(function(a,b){return a.localeCompare(b,'es');});
  var unknownEquipmentNames=Object.keys(unknownEquipment).sort(function(a,b){return a.localeCompare(b,'es');});
  return {source:source,sessions:importedSessions,setCount:parsed.setCount,skippedRows:parsed.skippedRows,
    duplicateCount:duplicateCount,newExerciseCount:newExerciseCount,unmappedTypes:parsed.unmappedTypes||{},
    approximatedTypes:parsed.approximatedTypes||{},unassignedMuscleNames:unassignedMuscleNames,
    unknownEquipmentNames:unknownEquipmentNames,profileChanged:JSON.stringify(S.profile)!==JSON.stringify(nextProfile),profile:nextProfile};
}
function commitCsvImport(){
  var pending=S.pendingCsvImport;
  if(!pending||(!pending.sessions.length&&!pending.profileChanged))return;
  if(S.cloudUser&&S.kind==='cloud'&&!S.ready){toast('Espera a que termine de cargar la cuenta antes de importar el CSV');return;}
  var importScope=storageScopeGeneration,previousProfile=clone(S.profile),previousSessions=S.sessions.slice();
  var importedSessions=pending.sessions;
  S.pendingCsvImport=null;S.profile=clone(pending.profile);
  if(!['db','cloud'].includes(S.kind)){
    S.sessions=previousSessions.concat(importedSessions);
    if(!Store.saveLocal()){S.profile=previousProfile;S.sessions=previousSessions;render();return;}
    updateCsvImportProgress(null);
    render();toast(importedSessions.length
      ? importedSessions.length+' entreno'+(importedSessions.length===1?'':'s')+' importado'+(importedSessions.length===1?'':'s')+' desde '+(pending.source==='lyfta'?'Lyfta':'Sobrecarga')
      : 'Perfil actualizado; los entrenos duplicados se omitieron');
    return;
  }
  var persistSessions=function(){
    return importedSessions.reduce(function(queue,session){
      return queue.then(function(saved){
        if(!isCurrentStorageScope(importScope))return Promise.reject(new Error('La cuenta cambió durante la importación'));
        return Store.saveSession(session).then(function(persisted){
          saved.push(persisted);
          updateCsvImportProgress({phase:'saving',completed:saved.length,total:importedSessions.length});
          return saved;
        });
      });
    },Promise.resolve([]));
  };
  updateCsvImportProgress(importedSessions.length?{phase:'saving',completed:0,total:importedSessions.length}:null);
  render();toast(importedSessions.length?'Importando entrenos…':'Actualizando el perfil…');
  Store.saveProfileNow().then(persistSessions).then(function(savedSessions){
    if(!isCurrentStorageScope(importScope))return;
    var savedById={};
    S.sessions.concat(savedSessions).forEach(function(session){savedById[session.id]=session;});
    S.sessions=Object.keys(savedById).map(function(id){return savedById[id];});
    updateCsvImportProgress(null);
    render();toast(importedSessions.length
      ? importedSessions.length+' entreno'+(importedSessions.length===1?'':'s')+' importado'+(importedSessions.length===1?'':'s')+' desde '+(pending.source==='lyfta'?'Lyfta':'Sobrecarga')
      : 'Perfil actualizado; los entrenos duplicados se omitieron');
  }).catch(function(error){
    if(!isCurrentStorageScope(importScope))return;
    console.error('Falló la importación CSV; se intentará revertir lo escrito',error);
    updateCsvImportProgress({phase:'rollback'});
    S.profile=previousProfile;
    Store.deleteSessions(importedSessions.map(function(session){return session.id;})).catch(function(rollbackError){
      console.error('No se pudieron revertir todos los entrenos de la importación CSV',rollbackError);
    }).then(function(){
      return Store.saveProfileNow().catch(function(rollbackError){
        console.error('No se pudo restaurar el perfil previo a la importación CSV',rollbackError);
      });
    }).then(function(){
      updateCsvImportProgress(null);
      render();toast('No se pudo completar la importación CSV; revisa la conexión y vuelve a intentarlo');
    });
  });
}

/* ---------- presentación de series ---------- */
var CHIP = {
  sube:['go','Sube de peso'], reps:['acc','Sumar reps'], confirma:['warn','Confirmar'],
  mantener:['warn','Mantener'], bajar:['stop','Bajar'], nuevo:['mut','Nuevo'],
  mejor:['go','Mejor'], igual:['warn','Igual'], peor:['stop','Peor']
};
function chip(st){ var c = CHIP[st] || CHIP.nuevo; return '<span class="chip ' + c[0] + '">' + c[1] + '</span>'; }
function setsText(sets, withWarm){
  if(sets.some(function(s){ return s.side === 'right' || s.side === 'left'; })){
    var pairs = {};
    sets.forEach(function(s){
      if(s.pair === undefined || (setType(s) === 'warmup' && !withWarm)) return;
      var key = String(s.pair);
      if(!pairs[key]) pairs[key] = {};
      pairs[key][s.side] = s;
    });
    return Object.keys(pairs).sort(function(a,b){ return +a - +b; }).map(function(key){
      var pair = pairs[key], parts = [];
      ['right','left'].forEach(function(side){
        var s = pair[side]; if(!s) return;
        var type = setType(s);
        var label = side === 'right' ? 'Der.' : 'Izq.';
        if(type !== 'normal') label += ' ' + SET_TYPES[type];
        var text = label + ': ' + weightText(s.w) + ' × ' + s.r;
        if(s.rir !== null && s.rir !== undefined && type !== 'warmup') text += ' · ' + effTxt(s.rir, S.profile.settings);
        parts.push(text);
      });
      return 'Serie ' + (+key+1) + ': ' + parts.join(' · ');
    }).join(' | ');
  }
  var groups = [], cur = null;
  sets.forEach(function(s){
    var type = setType(s);
    if(type === 'warmup' && !withWarm) return;
    var key = type + ':' + (s.side || '') + ':' + s.w;
    if(!cur || cur.key !== key){ cur = {key:key, w:s.w, type:type, side:s.side, reps:[], rirs:[]}; groups.push(cur); }
    cur.reps.push(s.r); if(s.rir !== null && s.rir !== undefined) cur.rirs.push(s.rir);
  });
  return groups.map(function(g){
    var prefix = g.side ? (g.side === 'right' ? 'Der. ' : 'Izq. ') : '';
    prefix += g.type === 'warmup' ? 'cal. ' : (g.type === 'normal' ? '' : SET_TYPES[g.type] + ': ');
    var t = prefix + weightText(g.w) + ' × ' + g.reps.join(', ');
    if(g.rirs.length && g.type !== 'warmup') t += ' · ' + effTxt(mean(g.rirs), S.profile.settings);
    return t;
  }).join(' | ');
}
function barHtml(a, ex){
  if(a.sidePlans){
    return '<div class="side-progress">' + ['right','left'].map(function(side){
      var plan = a.sidePlans[side], name = side === 'right' ? 'Derecho' : 'Izquierdo';
      var p = Math.round(Math.min(1, plan.progress) * 100);
      return '<div class="barwrap"><div class="small muted">' + name + '</div><div class="bar" role="img" aria-label="Avance del lado ' + name.toLowerCase() + ': ' + p + '%"><i class="' + (p >= 100 ? 'full' : '') + '" style="width:' + p + '%"></i></div>' +
        '<div class="barlab"><span>' + weightText(plan.W) + '</span><span>' + weightText(plan.progressTarget || plan.W + ex.inc) + '</span></div></div>';
    }).join('') + '</div>';
  }
  var p = Math.round(Math.min(1, a.progress) * 100);
  var targetWeight = a.progressTarget || a.W + ex.inc;
  return '<div class="barwrap"><div class="bar" role="img" aria-label="Avance hacia ' + weightText(targetWeight) + ': ' + p + '%"><i class="' + (p >= 100 ? 'full' : '') + '" style="width:' + p + '%"></i></div>' +
    '<div class="barlab"><span>' + weightText(a.W) + '</span><span>' + weightText(targetWeight) + '</span></div></div>';
}

/* ---------- borrador del entreno de hoy ---------- */
function ensureRowMode(row, unilateral){
  var type = setType(row);
  if(unilateral){
    if(row.savedSides){
      row.right = row.savedSides.right; row.left = row.savedSides.left; delete row.savedSides;
    } else if(!row.right || !row.left){
      var side = function(){ return {w:row.w || '', r:row.r || '', rir:row.rir || '', weightTouched:row.weightTouched}; };
      row.right = side(); row.left = side();
    }
    row.type = type; delete row.w; delete row.r; delete row.rir; delete row.warm;
  } else if(row.right || row.left){
    var right = row.right || {}, left = row.left || {};
    row.w = right.w || left.w || ''; row.r = right.r || left.r || ''; row.rir = right.rir || left.rir || '';
    if(right.weightTouched === true || left.weightTouched === true) row.weightTouched = true;
    else if(right.weightTouched === false && left.weightTouched === false) row.weightTouched = false;
    else delete row.weightTouched;
    row.savedSides = {right:clone(right), left:clone(left)};
    delete row.right; delete row.left;
  }
  return row;
}
function rowsToSets(rows, unilateral){
  return rows.reduce(function(all, raw, i){
    var r = ensureRowMode(raw, unilateral);
    if(unilateral){
      ['right','left'].forEach(function(side){
        var values = r[side], effort = String(values.rir).trim() === '' ? null : num(values.rir);
        var unilateralSet={w:num(values.w), r:num(values.r), rir:effort, type:setType(r), side:side, pair:i};
        ['progression','targetMin','targetMax','targetRir','loadPercent','slotId','stage'].forEach(function(key){if(r[key]!==undefined) unilateralSet[key]=r[key];});
        if(r.restMs > 0) unilateralSet.restMs=Number(r.restMs);
        all.push(unilateralSet);
      });
    } else {
      var rir = String(r.rir).trim() === '' ? null : num(r.rir);
      var bilateralSet={w:num(r.w), r:num(r.r), rir:rir, type:setType(r)};
      ['progression','targetMin','targetMax','targetRir','loadPercent','slotId','stage'].forEach(function(key){if(r[key]!==undefined) bilateralSet[key]=r[key];});
      if(r.restMs > 0) bilateralSet.restMs=Number(r.restMs);
      all.push(bilateralSet);
    }
    return all;
  }, []);
}
function newRow(w, unilateral){
  var value = w ? String(w).replace('.', ',') : '';
  var row = {type:'normal'};
  if(unilateral){
    row.right = {w:value, r:'', rir:'', weightTouched:false}; row.left = {w:value, r:'', rir:'', weightTouched:false};
  } else { row.w=value; row.r=''; row.rir=''; row.weightTouched=false; }
  return row;
}
function plannedRow(plan, unilateral, fallback){
  var row = newRow(fallback, unilateral);
  if(unilateral && plan && plan.sidePlans){
    row.right.w = String(plan.sidePlans.right.nextW).replace('.', ',');
    row.left.w = String(plan.sidePlans.left.nextW).replace('.', ',');
  }
  return row;
}
function appendSpecialRows(rows, plan, unilateral, fallback, item){
  specialSetTypes(item).forEach(function(type){
    var row=plannedRow(plan,unilateral,fallback);
    row.type=type;
    rows.push(row);
  });
}
function defaultWarmupPercent(index){
  return [50,80,90,95,97,98,99,99,99,99][index] || 99;
}
function warmupSettings(ex){
  return {
    warmupMode:ex.warmupMode === 'manual' ? 'manual' : 'auto',
    warmupStep:Number(ex.warmupStep) > 0 ? Number(ex.warmupStep) : (Number(ex.inc) > 0 ? Number(ex.inc) : 2.5),
    warmupPercents:Array.from({length:Number(ex.warmupSets) || 0}, function(_, index){
      var value = ex.warmupPercents && num(ex.warmupPercents[index]);
      return value !== null && value > 0 && value <= 100 ? value : defaultWarmupPercent(index);
    })
  };
}
function warmupWeight(load, percent, step){
  if(!(Number(load) > 0) || !(Number(percent) > 0) || !(Number(step) > 0)) return '';
  var rounded = Math.floor((Number(load) * Number(percent) / 100 + 1e-9) / Number(step)) * Number(step);
  return rounded > 0 ? String(Math.round(rounded * 100) / 100).replace('.', ',') : '';
}
function syncAutoWarmupWeights(en, ex){
  var settings = warmupSettings(ex);
  if(settings.warmupMode !== 'auto') return;
  var work = en.rows.find(function(row){ return setType(row) !== 'warmup' && row.progression !== false; }) ||
    en.rows.find(function(row){ return setType(row) !== 'warmup'; });
  var plan = planFor(ex);
  var warmIndex = 0;
  en.rows.forEach(function(row){
    if(setType(row) !== 'warmup') return;
    var percent = Number(row.loadPercent) || settings.warmupPercents[warmIndex] || defaultWarmupPercent(warmIndex);
    if(ex.unilateral){
      ['right','left'].forEach(function(side){
        var entered = work && work[side] ? num(work[side].w) : null;
        var planned = plan.sidePlans && plan.sidePlans[side] ? plan.sidePlans[side].nextW : plan.nextW;
        row[side].w = warmupWeight(entered || planned, percent, settings.warmupStep);
      });
    } else {
      var enteredWeight = work ? num(work.w) : null;
      row.w = warmupWeight(enteredWeight || plan.nextW, percent, settings.warmupStep);
    }
    warmIndex++;
  });
}
function previousExerciseSessions(exId, scope, routineId){
  return S.sessions.filter(function(session){
    return (!scope || scope==='any' || (scope==='sameRoutine' && routineId && session.routineId===routineId)) &&
      session.entries.some(function(entry){ return entry.exId===exId; });
  }).sort(function(a,b){
    return a.date===b.date ? (Number(b.ts)||0)-(Number(a.ts)||0) : (a.date<b.date?1:-1);
  });
}
function previousExerciseEntry(exId, scope, routineId){
  var sessions=previousExerciseSessions(exId,scope,routineId);
  if(!sessions.length) return null;
  var session=sessions[0], entries=session.entries.filter(function(entry){ return entry.exId===exId; });
  if(!entries.length) return null;
  var sets=[];
  entries.forEach(function(entry){ sets=sets.concat(entry.sets || []); });
  return {session:session, entry:entries[0], sets:sets};
}
function quickFillPreviousWeight(entry, ex){
  var previous=previousExerciseEntry(entry.exId, S.profile.settings.previousExerciseScope, S.draft.routineId);
  if(!previous || !!previous.entry.unilateral !== !!ex.unilateral) return false;
  var progresses=function(set){return typeof set.progression==='boolean'?set.progression:setType(set)==='normal';};
  var source=previous.sets.filter(function(set){ return progresses(set) && validWeight(set.w) && validReps(set.r); });
  if(ex.unilateral){
    var pairs={};
    source.forEach(function(set){
      if(set.pair===undefined || (set.side!=='right' && set.side!=='left')) return;
      var key=String(set.pair);
      if(!pairs[key]) pairs[key]={};
      pairs[key][set.side]=set;
    });
    source=Object.keys(pairs).sort(function(a,b){return Number(a)-Number(b);}).map(function(key){
      var pair=pairs[key];
      return pair.right && pair.left ? pair : null;
    }).filter(Boolean);
  }
  if(!source.length) return false;
  var changed=false, workIndex=0;
  entry.rows.forEach(function(row){
    if(!progresses(row)) return;
    var candidate = source[workIndex] || source[source.length-1];
    if(!candidate) return;
    if(ex.unilateral){
      ['right','left'].forEach(function(side){
        if(!row[side]) row[side]={w:'',r:'',rir:''};
        var previousSide=candidate[side];
        if(previousSide && validWeight(previousSide.w) && validReps(previousSide.r) && weightCanBeFilled(row[side])){
          row[side].w = String(previousSide.w); changed = true;
        }
      });
    } else if(weightCanBeFilled(row)){ row.w = String(candidate.w); changed = true; }
    workIndex++;
  });
  return changed;
}
function applyPreviousValues(exId, rows, unilateral, routineId){
  var previous=previousExerciseEntry(exId,S.profile.settings.previousExerciseScope,routineId);
  if(!previous || !!previous.entry.unilateral!==!!unilateral) return;
  var progresses=function(set){return typeof set.progression==='boolean'?set.progression:setType(set)==='normal';};
  var sets=previous.sets.filter(function(set){ return progresses(set) && validWeight(set.w) && validReps(set.r); });
  var pairs={};
  if(unilateral){
    sets.forEach(function(set){
      if(set.pair===undefined) return;
      var key=String(set.pair);
      if(!pairs[key]) pairs[key]={};
      pairs[key][set.side]=set;
    });
    sets=Object.keys(pairs).sort(function(a,b){return Number(a)-Number(b);}).map(function(key){return pairs[key];})
      .filter(function(pair){return pair.left&&pair.right;});
  }
  var workIndex=0;
  rows.forEach(function(row){
    if(!progresses(row)) return;
    var past=sets[workIndex++];
    if(!past) return;
    if(unilateral){
      ['left','right'].forEach(function(side){
        row[side].w=String(past[side].w);
        row[side].r=String(past[side].r);
        row[side].rir=past[side].rir===null||past[side].rir===undefined?'':String(past[side].rir);
      });
    }else{
      row.w=String(past.w);
      row.r=String(past.r);
      row.rir=past.rir===null||past.rir===undefined?'':String(past.rir);
    }
  });
}
function weightCanBeFilled(target){
  if(target.weightTouched === true) return false;
  return target.weightTouched === false || String(target.w === undefined || target.w === null ? '' : target.w).trim() === '';
}
function copyFirstWeightToUntouched(entry, unilateral){
  var workRows=entry.rows.filter(function(row){return setType(row)!=='warmup';});
  var source=workRows[0], sides=unilateral?['right','left']:['weight'];
  var sourceAvailable=sides.some(function(side){
    var values=side==='weight'?source:source&&source[side];
    return values&&validWeight(values.w);
  });
  if(!sourceAvailable) return {sourceAvailable:false,copied:0};
  var copied=0;
  workRows.slice(1).forEach(function(row){
    if(unilateral) ensureRowMode(row,true);
    sides.forEach(function(side){
      var target=side==='weight'?row:row[side], sourceValues=side==='weight'?source:source[side];
      if(!target||!sourceValues||!validWeight(sourceValues.w)||!weightCanBeFilled(target)) return;
      target.w=String(sourceValues.w);
      copied++;
    });
  });
  return {sourceAvailable:true,copied:copied};
}
function refreshAutoWarmupInputs(ei, en, ex){
  syncAutoWarmupWeights(en, ex);
  en.rows.forEach(function(row, ri){
    if(setType(row) !== 'warmup') return;
    if(ex.unilateral){
      ['right','left'].forEach(function(side){
        var input = $('[data-f="w"][data-ei="' + ei + '"][data-ri="' + ri + '"][data-side="' + side + '"]');
        if(input) input.value = weightInput(row[side].w);
      });
    } else {
      var input = $('[data-f="w"][data-ei="' + ei + '"][data-ri="' + ri + '"]');
      if(input) input.value = weightInput(row.w);
    }
  });
}
function nextRow(previous, unilateral){
  if(!unilateral) return newRow(previous ? previous.w : '');
  var row = newRow('', true);
  if(previous && previous.right && previous.left){
    row.right.w = previous.right.w; row.left.w = previous.left.w;
  }
  return row;
}
function addEntry(exId){
  var ex = exById(exId), p = planFor(ex), rows = planSetRows(ex,p);
  if(!S.draft.date) S.draft.date = iso(new Date());
  if(!S.draft.startedAt) S.draft.startedAt = Date.now();
  applyPreviousValues(exId,rows,ex.unilateral,S.draft.routineId);
  syncAutoWarmupWeights({rows:rows}, ex);
  var newEntry={uiId:uid('entry_'), exId:exId, baseExId:exId, rows:rows};
  S.draft.entries.push(newEntry);
  if(S.draft.entries.length>1) S.draft.entries.forEach(function(entry){ S.collapsedEntries.add(entry.uiId); });
  S.draft.collapsedEntryIds=Array.from(S.collapsedEntries);
  saveDraft();
}
function effDisplay(row){
  if(String(row.rir).trim() === '') return '';
  var v = num(row.rir); if(v === null) return '';
  return fmt(S.profile.settings.mode === 'rpe' ? 10 - v : v);
}
function adjustWorkoutValue(entryIndex, rowIndex, field, direction, side){
  var entry=S.draft.entries[entryIndex], row=entry&&entry.rows[rowIndex];
  if(!entry||!row) return false;
  var ex=effEx(entry), target=side?ensureRowMode(row,true)[side]:row;
  var step=field==='w'?exerciseLoadStep(ex):1, current=num(target[field]);
  if(current===null){
    if(field!=='r') return false;
    current=Number(target.targetMin)||Number(ex.min)||1;
  }
  target[field]=String(Math.max(0,Math.round((current+direction*step)*100)/100));
  if(field==='w'){ target.weightTouched=true; refreshAutoWarmupInputs(entryIndex,entry,ex); }
  return true;
}
function effortQuickHtml(ei,ri,side,mode,current){
  var values=mode==='rpe'?[10,9,8,7]:[0,1,2,3];
  return '<div class="effort-quick" role="group" aria-label="Seleccionar '+(mode==='rpe'?'RPE':'RIR')+'">'+values.map(function(value){
    var selected=Number(current)=== (mode==='rpe'?10-value:value);
    return '<button type="button" class="effort-chip'+(selected?' is-selected':'')+'" data-act="set-effort" data-value="'+value+'" data-side="'+(side||'')+'" data-ei="'+ei+'" data-ri="'+ri+'">'+(mode==='rpe'?value:(value===3?'3+':value))+'</button>';
  }).join('')+'</div>';
}
function recommendationStateLine(a){
  var labelMap = {
    sube:'Sube peso',
    reps:'Suma reps',
    confirma:'Confirmar',
    mantener:'Mantén',
    bajar:'Baja peso',
    nuevo:'Nuevo'
  };
  var headline = labelMap[a.status] || 'Objetivo';
  return '<div class="goal-state-line"><div class="goal-state-copy"><span>Estado</span>' + chip(a.status) + '</div><strong>' + esc(headline) + ' · ' + esc(a.headline) + '</strong></div>';
}
function progressionSignalsHtml(signals){
  if(!signals) return '';
  var notices=[];
  if(signals.pause) notices.push('<aside class="progression-signal pause" role="status"><strong>Regreso tras una pausa</strong><span>Han pasado '+signals.pause.days+' días desde la última sesión de este ejercicio. Considera empezar con un '+signals.pause.percent+'% menos y ajusta según cómo te sientas. No se cambia el peso automáticamente.</span></aside>');
  if(signals.plateau) notices.push('<aside class="progression-signal plateau" role="status"><strong>Posible meseta</strong><span>Las últimas '+signals.plateau.sessions+' sesiones fueron muy parecidas ('+weightText(signals.plateau.weight)+' × '+Math.round(signals.plateau.reps)+' reps). Considera variar el rango, revisar la técnica o hacer una semana más liviana.</span></aside>');
  if(signals.record) notices.push('<aside class="progression-signal record" role="status"><strong>Posible récord personal</strong><span>La carga actual supera tu mayor peso registrado en este ejercicio. Verifica la técnica antes de darlo por válido.</span></aside>');
  if(signals.structure) notices.push('<p class="progression-structure"><strong>Top set + back-off:</strong> la serie superior guía la progresión y las series de descarga aportan volumen.</p>');
  if(signals.easyJump) notices.push('<p class="progression-easy"><strong>Esfuerzo muy cómodo:</strong> el siguiente salto disponible es '+weightText(signals.easyJump.to)+' si el equipo lo permite. Es una propuesta, no un cambio automático.</p>');
  return notices.join('');
}
function progressionMathHtml(ex, result){
  if(!result || !Number.isFinite(Number(result.W)) || !Number.isFinite(Number(result.progressIncrease))) return '';
  var intended=Number(ex.inc)||0, available=exerciseLoadStep(ex), used=Number(result.progressIncrease);
  return '<p class="progression-math"><strong>Cómo se calcula la subida</strong><span>Salto deseado: '+esc(weightText(intended))+' · disponible en el equipo: cada '+esc(weightText(available))+'</span><span>Se aplicaría '+esc(weightText(used))+': '+esc(weightText(result.W))+' + '+esc(weightText(used))+' = '+esc(weightText(result.progressTarget))+'.</span></p>';
}
function liveHtml(ei){
  var en = S.draft.entries[ei], ex = effEx(en);
  var sets = rowsToSets(en.rows, ex.unilateral);
  var hist = entriesFor(ex.id), last = hist[hist.length-1];
  var datedSets = effectiveSetsFor(ex, sets, S.draft.date || iso(new Date()));
  var a = analyze(ex, datedSets, last ? effectiveSetsFor(ex, last.sets, last.date) : null, S.profile.settings, {history:hist, currentDate:S.draft.date || iso(new Date())});
  if(!a) return '<p class="muted small">' + (ex.unilateral
    ? 'Completa peso y repeticiones en ambos lados para ver tu progreso.'
    : 'Anota tus series y verás cuánto te falta para subir de peso.') + '</p>';
  var resultSets = datedSets.filter(function(set){ return countsForProgress(set) && validWeight(set.w) && validReps(set.r); });
  return progressionSignalsHtml(a.signals) + recommendationStateLine(a) + barHtml(a, ex) + progressionMathHtml(ex,a) +
    '<details class="goal-more"><summary>Ver motivo</summary><p class="muted small">Resultado de hoy: ' + esc(setsText(resultSets)) + '</p><p class="small">' + esc(a.detail) + '</p></details>';
}
function previousWorkSet(exId, workIndex, unilateral){
  var previous=previousExerciseEntry(exId,S.profile.settings.previousExerciseScope,S.draft.routineId);
  if(!previous || !!previous.entry.unilateral !== !!unilateral) return null;
  var sets=previous.sets;
  if(!unilateral){
    var normalSets = sets.filter(function(set){ return countsForProgress(set) && validWeight(set.w) && set.r > 0; });
    return normalSets[workIndex] ? {set:normalSets[workIndex],session:previous.session} : null;
  }
  var pairs = {};
  sets.forEach(function(set){
    if(set.pair === undefined || !countsForProgress(set) || !(validWeight(set.w) && set.r > 0)) return;
    var key = String(set.pair);
    if(!pairs[key]) pairs[key] = {};
    pairs[key][set.side] = set;
  });
  var complete = Object.keys(pairs).sort(function(a,b){ return Number(a) - Number(b); })
    .map(function(key){ return pairs[key]; })
    .filter(function(pair){ return pair.right && pair.left; });
  return complete[workIndex] ? {set:complete[workIndex],session:previous.session} : null;
}
function hasEffortValue(set){
  return !!set && set.rir!==null && set.rir!==undefined && String(set.rir).trim()!=='' && Number.isFinite(Number(set.rir));
}
function previousEffortText(set){
  if(!hasEffortValue(set)) return 'esfuerzo sin registrar';
  var effort=S.profile.settings.mode==='rpe' ? 10-Number(set.rir) : Number(set.rir);
  return (S.profile.settings.mode==='rpe'?'RPE ':'RIR ')+fmt(effort);
}
function compareWorkSet(current,previous){
  var parts=[], currentWeight=Number(current.w), previousWeight=Number(previous.w);
  var weightDiff=Math.abs(currentWeight-previousWeight)<0.0001 ? 0 : currentWeight-previousWeight;
  var repsDiff=Number(current.r)-Number(previous.r);
  var repsChange=Math.abs(repsDiff)+' repetición'+(Math.abs(repsDiff)===1?'':'es');
  if(weightDiff===0){
    parts.push(repsDiff===0?'mismas repeticiones y peso':(repsDiff>0?'sumaste ':'hiciste ')+repsChange+(repsDiff>0?' más':' menos')+' con el mismo peso');
  }else{
    parts.push((weightDiff>0?'aumentaste el peso ':'bajaste el peso ')+weightText(Math.abs(weightDiff)));
    parts.push(repsDiff===0?'mismas repeticiones':(repsDiff>0?'sumaste ':'hiciste ')+repsChange+(repsDiff>0?' más':' menos'));
  }
  if(hasEffortValue(current)&&hasEffortValue(previous)){
    var effortDiff=Number(current.rir)-Number(previous.rir);
    if(effortDiff<0) parts.push('más esfuerzo ('+previousEffortText(previous)+' → '+previousEffortText(current)+')');
    else if(effortDiff>0) parts.push('menos esfuerzo ('+previousEffortText(previous)+' → '+previousEffortText(current)+')');
    else parts.push('mismo esfuerzo ('+previousEffortText(current)+')');
  }else if(hasEffortValue(current)){
    parts.push('esfuerzo actual '+previousEffortText(current));
  }else if(hasEffortValue(previous)){
    parts.push('esfuerzo actual sin registrar (anterior '+previousEffortText(previous)+')');
  }
  var currentHasEffort=hasEffortValue(current), previousHasEffort=hasEffortValue(previous);
  var effortUnchanged=(currentHasEffort&&previousHasEffort&&Number(current.rir)===Number(previous.rir)) ||
    (!currentHasEffort&&!previousHasEffort);
  var noChange=weightDiff===0&&repsDiff===0&&effortUnchanged;
  return noChange?'Igual que la vez anterior: '+parts.join(' · '):parts.join(' · ');
}
function completedComparisonHtml(row,previous,unilateral){
  if(!row.restTriggered||!previous) return '';
  var summary;
  if(unilateral){
    summary=['right','left'].map(function(side){
      var current=row[side]||{}, past=previous.set[side];
      return (side==='right'?'Derecho: ':'Izquierdo: ')+(past?compareWorkSet({w:current.w,r:current.r,rir:current.rir},past):'sin referencia anterior');
    }).join(' · ');
  }else summary=compareWorkSet({w:row.w,r:row.r,rir:row.rir},previous.set);
  return '<span class="set-comparison">'+esc(summary)+'</span>';
}
function refreshEntryComparison(ei,ri){
  var entry=S.draft.entries[ei], row=entry&&entry.rows[ri], exercise=entry&&effEx(entry);
  var card=$('section.card[data-ei="'+ei+'"]'), setElement=card&&$('.set[data-ri="'+ri+'"]',card);
  if(!row||!exercise||!setElement) return;
  var workIndex=entry.rows.slice(0,ri+1).filter(countsForProgress).length-1;
  var previous=countsForProgress(row)&&workIndex>=0?previousWorkSet(entry.exId,workIndex,exercise.unilateral):null;
  var html=completedComparisonHtml(row,previous,exercise.unilateral);
  var current=$('.set-comparison',setElement), finishButton=$('.set-finish',setElement);
  if(html&&current) current.outerHTML=html;
  else if(html&&finishButton) finishButton.insertAdjacentHTML('afterend',html);
  else if(current) current.remove();
}
function previousReferenceHtml(exId, workIndex, unilateral, match){
  match = match || previousWorkSet(exId, workIndex, unilateral);
  var previous=match && match.set;
  if(!previous) return '';
  var effort=unilateral
  ? ' · '+(S.profile.settings.mode==='rpe'?'RPE':'RIR')+' der. '+(hasEffortValue(previous.right)?fmt(S.profile.settings.mode==='rpe'?10-Number(previous.right.rir):previous.right.rir):'—')+' / izq. '+(hasEffortValue(previous.left)?fmt(S.profile.settings.mode==='rpe'?10-Number(previous.left.rir):previous.left.rir):'—')
  : ' · '+previousEffortText(previous);
  var source=match.session.routineName || (match.session.routineId&&S.profile.routines[match.session.routineId]
    ? S.profile.routines[match.session.routineId].name
    : 'entreno libre');
  var value = unilateral
    ? 'Anterior ('+dFmt(match.session.date)+' · '+source+'): der. ' + weightText(previous.right.w) + ' × ' + previous.right.r + ' · izq. ' + weightText(previous.left.w) + ' × ' + previous.left.r+effort
    : 'Anterior ('+dFmt(match.session.date)+' · '+source+'): ' + weightText(previous.w) + ' × ' + previous.r+effort;
  return '<span class="set-reference">' + esc(value) + '</span>';
}
function substitutionExerciseLabel(id){
  var ex=exById(id);
  return exName(id)+' · '+equipmentLabel(ex)+' · '+(MUSCLE_GROUPS[muscleGroupId(muscleId(ex))]||'Otro')+' · '+(ex.unilateral?'Unilateral':'Bilateral');
}
function substitutionNeedsConfirmation(entry,exerciseId){
  var target=exById(exerciseId);
  return !target || entryHasWorkoutData(entry) || !!effEx(entry).unilateral!==!!target.unilateral;
}
function exerciseSubstitutions(exId){
  var exercise=exById(exId);
  return exercise && Array.isArray(exercise.substitutions)
    ? exercise.substitutions.filter(function(id,index,all){
        return id!==exId && all.indexOf(id)===index && exById(id) && !exById(id).archived;
      })
    : [];
}
function entryHasWorkoutData(entry){
  return entry.rows.some(function(row){
    if(row.restTriggered) return true;
    return ['w','r','rir'].some(function(field){
      return String(row[field]===undefined?'':row[field]).trim()!=='' ||
        (row.right && String(row.right[field]===undefined?'':row.right[field]).trim()!=='') ||
        (row.left && String(row.left[field]===undefined?'':row.left[field]).trim()!=='');
    });
  });
}
function resetEntryExercise(entry, exerciseId){
  var baseId=entry.baseExId||entry.exId;
  var hasBaseCfg=Object.prototype.hasOwnProperty.call(entry,'substitutionBaseCaptured');
  var baseCfg=hasBaseCfg?entry.substitutionBaseCfg:(entry.cfg||entry.routineCfg||null);
  var original=exerciseId===baseId, target=exById(exerciseId);
  if(!target) return false;
  entry.rows.forEach(cancelRestForRow);
  if(!original && !hasBaseCfg){
    entry.substitutionBaseCfg=entry.cfg ? clone(entry.cfg) : null;
    entry.substitutionBaseCaptured=true;
  }
  entry.exId=exerciseId;
  if(original){
    entry.cfg=baseCfg ? clone(baseCfg) : null;
    delete entry.substitutionBaseCfg;
    delete entry.substitutionBaseCaptured;
    delete entry.substituteFor;
  }else{
    var config=entry.substitutionBaseCaptured?entry.substitutionBaseCfg:(entry.cfg||entry.routineCfg||{});
    entry.cfg=Object.assign({},config?clone(config):{},{unilateral:!!target.unilateral});
    entry.substituteFor=baseId;
  }
  var ex=effEx(entry), plan=planFor(ex), rows=[];
  for(var warmIndex=0;warmIndex<(Number(ex.warmupSets)||0);warmIndex++){
    var warm=newRow(warmupSettings(ex).warmupMode==='manual'?'':plan.nextW,ex.unilateral);
    warm.type='warmup'; rows.push(warm);
  }
  for(var setIndex=0;setIndex<(Number(ex.sets)||1);setIndex++) rows.push(plannedRow(plan,ex.unilateral,plan.nextW));
  applyPreviousValues(exerciseId,rows,ex.unilateral,S.draft.routineId);
  syncAutoWarmupWeights({rows:rows},ex);
  entry.rows=rows;
  return true;
}
function workingDone(){
  var c = 0;
  S.draft.entries.forEach(function(en){
    var ex = effEx(en);
    if(ex.unilateral){
      en.rows.forEach(function(raw){
        var row = ensureRowMode(raw, true), right = row.right, left = row.left;
        if(isWorkSet(row) && validWeight(right.w) && num(right.r) > 0 && validWeight(left.w) && num(left.r) > 0) c++;
      });
    } else rowsToSets(en.rows, false).forEach(function(s){ if(isWorkSet(s) && validWeight(s.w) && s.r > 0) c++; });
  });
  return c;
}
function goalHtml(ex, planned){
  var p = planned || planFor(ex);
  var plan = '<p class="muted small">' + ex.sets + (ex.unilateral ? ' rondas · cada lado: ' : ' series × ') + ex.min + '–' + ex.max + ' reps · esfuerzo por serie: ' + esc(tgtText(ex, S.profile.settings)) + ' · salto ' + weightText(ex.inc) + '</p>';
  if(p.status === 'nuevo'){
    return '<details class="goal"><summary class="goal-summary"><span class="goal-summary-copy">' + chip('nuevo') + '<strong>Primera vez</strong></span><span class="goal-summary-chevron" aria-hidden="true">▸</span></summary>' +
      '<div class="goal-body"><p class="small">Elige un peso con el que llegues a ' + ex.min + '–' + ex.max + ' reps con ' + esc(tgtText(ex, S.profile.settings)) + (ex.unilateral ? ' en cada lado' : '') + '. Con eso te armo el objetivo del próximo entreno.</p>' + plan + '</div></details>';
  }
  return '<details class="goal"><summary class="goal-summary"><span class="goal-summary-copy">' + chip(p.status) + '<span class="goal-h num' + (p.sidePlans ? ' goal-sides' : '') + '">' + esc(p.displayTarget || (weightText(p.nextW) + ' × ' + p.target.join(' · '))) + '</span></span><span class="goal-summary-chevron" aria-hidden="true">▸</span></summary>' +
    '<div class="goal-body">' + barHtml(p, ex) + progressionMathHtml(ex,p) +
    '<details class="goal-more"><summary>Ver motivo</summary><p class="muted small">Último entreno, ' + dFmt(p.last.date) + ': ' + esc(setsText(p.last.sets)) + '</p><p class="small">' + esc(p.detail) + '</p>' + plan + '</details></div></details>';
}
function previousWorkoutSummaryHtml(plan){
  if(!plan || plan.status==='nuevo' || !plan.last) return '';
  var target=plan.displayTarget || (Number.isFinite(plan.nextW) && plan.target
    ? weightText(plan.nextW)+' × '+plan.target.join(' · ')
    : '');
  if(!target) return '';
  return '<div class="previous-workout-summary"><p><strong>Último entreno · '+esc(dFmt(plan.last.date))+':</strong> '+esc(setsText(plan.last.sets))+'</p>' +
    '<p><strong>Hoy busca:</strong> '+esc(target)+'</p></div>';
}
function setValidationWarningsHtml(entry){
  var ex=effEx(entry), warnings=[];
  entry.rows.forEach(function(row,index){
    if(!isWorkSet(row)||rowComplete(row,ex.unilateral)) return;
    var entered=ex.unilateral
      ? ['right','left'].some(function(side){return row[side]&&['w','r','rir'].some(function(key){return String(row[side][key]||'').trim()!=='';});})
      : ['w','r','rir'].some(function(key){return String(row[key]||'').trim()!=='';});
    if(entered) warnings.push('La serie '+(index+1)+' está incompleta.');
  });
  var slots=setPlanFor(ex).filter(function(slot){return slot.type==='dropset';});
  var configuredDrops={};
  slots.forEach(function(slot){
    configuredDrops[slot.id]=true;
    var count=entry.rows.filter(function(row){return row.slotId===slot.id&&setType(row)==='dropset';}).length;
    if(count<slot.stages||count<2) warnings.push('El drop set configurado con '+slot.stages+' tramos tiene solo '+count+' fila'+(count===1?'':'s')+' en este entreno.');
  });
  var manualDrops={};
  entry.rows.forEach(function(row){if(setType(row)==='dropset') manualDrops[row.slotId||'manual']=true;});
  Object.keys(manualDrops).forEach(function(id){
    if(configuredDrops[id]) return;
    var count=entry.rows.filter(function(row){return setType(row)==='dropset'&&(row.slotId||'manual')===id;}).length;
    if(count<2) warnings.push('El drop set marcado tiene solo '+count+' tramo.');
  });
  return warnings.length?'<div class="set-validation-warning" role="status"><strong>Revisa estas series</strong><ul>'+warnings.map(function(message){return '<li>'+esc(message)+'</li>';}).join('')+'</ul><span>El aviso no impide guardar el entrenamiento.</span></div>':'';
}
function completedWorkSets(en, ex){
  var target = Math.max(1, en.rows.filter(isWorkSet).length);
  return Math.min(target, en.rows.filter(function(row){
    return isWorkSet(row) && row.restTriggered;
  }).length);
}
function workoutTotals(){
  var volume=0, planned=0;
  S.draft.entries.forEach(function(entry){
    var ex=effEx(entry);
    planned+=Math.max(1,entry.rows.filter(isWorkSet).length);
    rowsToSets(entry.rows,!!ex.unilateral).forEach(function(set){
      if(setType(set)!=='warmup'&&validWeight(set.w)&&validReps(set.r)) volume+=Number(set.w)*Number(set.r);
    });
  });
  return {volume:volume,planned:planned,done:workingDone()};
}
function workoutOverviewHtml(){
  var totals=workoutTotals(), progress=totals.planned?Math.min(100,totals.done/totals.planned*100):0;
  var progressMax=Math.max(totals.planned,totals.done,1);
  return '<section class="workout-overview" aria-label="Resumen del entrenamiento">'+
    '<div class="workout-overview-stats">'+
      '<div><span>Duración</span><strong class="num" id="workout-clock">'+formatDuration(Date.now()-(S.draft.startedAt||Date.now()))+'</strong></div>'+
      '<div><span>Carga × reps</span><strong class="num" id="workout-volume">'+volumeText(totals.volume)+' '+weightUnitLabel()+'·reps</strong></div>'+
      '<div><span>Series</span><strong class="num"><span id="done-count">'+totals.done+'</span><span class="workout-stat-divider"> / </span><span id="planned-count">'+totals.planned+'</span></strong></div>'+
    '</div><div class="workout-overview-progress"><div class="progress" role="progressbar" aria-label="Series completadas" aria-valuemin="0" aria-valuemax="'+progressMax+'" aria-valuenow="'+totals.done+'"><span id="workout-progress-bar" style="width:'+progress.toFixed(1)+'%"></span></div><span id="workout-progress-label">'+totals.done+' de '+totals.planned+' series</span></div></section>';
}
function calculatorRowIndexForEntry(entry){
  var next=entry.rows.findIndex(function(item){return isWorkSet(item)&&!item.restTriggered;});
  if(next>=0) return next;
  var last=-1;
  entry.rows.forEach(function(item,index){if(isWorkSet(item)) last=index;});
  return last;
}
function calculatorTargetForEntry(entry,rowIndex){
  var ex=effEx(entry), selectedIndex=Number.isInteger(rowIndex)?rowIndex:calculatorRowIndexForEntry(entry), row=entry.rows[selectedIndex];
  if(row){
    var values=ex.unilateral?[ensureRowMode(row,true).right.w,ensureRowMode(row,true).left.w]:[row.w];
    var entered=values.map(num).filter(function(value){return value!==null&&value>=0;})[0];
    if(entered!==undefined) return entered;
  }
  var plan=planFor(ex);
  return plan&&Number.isFinite(plan.nextW)?plan.nextW:null;
}
function entryHtml(en, ei){
  if(!exById(en.exId)) return '';
  var ex = effEx(en);
  var mode = S.profile.settings.mode;
  var effLab = mode === 'rpe' ? 'RPE' : 'RIR';
  var p = planFor(ex);
  var calculatorRowIndex=calculatorRowIndexForEntry(en), calculatorTarget=calculatorTargetForEntry(en,calculatorRowIndex);
  var calculatorTool=loadTools().filter(function(tool){return tool.id===ex.loadToolId;})[0];
  var calculatorHint=calculatorTarget===null?'Calcula el peso de una serie':'Serie '+(calculatorRowIndex+1)+' · '+weightText(calculatorTarget)+(calculatorTool&&calculatorTool.type==='independent'?' por brazo':' total');
  var targetSets = Math.max(1, en.rows.filter(isWorkSet).length);
  var completedSets = completedWorkSets(en, ex);
  var currentSetIndex=en.rows.findIndex(function(row){return isWorkSet(row)&&!row.restTriggered;});
  var collapsed = S.collapsedEntries.has(en.uiId);
  var collapsedSummary = completedSets >= targetSets
    ? 'Completado · listo para el resumen'
    : currentSetIndex >= 0
      ? 'Siguiente: serie '+(currentSetIndex+1)+(p&&p.target&&p.target[currentSetIndex]!==undefined?' · '+p.target[currentSetIndex]+' reps':'')
      : 'Listo para empezar';
  var baseExId=en.baseExId||en.exId, alternatives=exerciseSubstitutions(baseExId);
  var substitutionHtml=alternatives.length
    ? (function(){
        var filters=substitutionFilter('workout',en.uiId);
        var filtered=filteredSubstitutions(baseExId,'workout',en.uiId);
        if(en.exId!==baseExId&&filtered.indexOf(en.exId)<0) filtered.unshift(en.exId);
        return '<div class="workout-substitution"><span class="small muted">Ejercicio de hoy · la rutina original no cambia automáticamente</span><div class="substitution-filters"><label class="field"><span class="lab">Equipo</span><select class="txt" data-substitution-filter="equipment" data-kind="workout" data-id="'+esc(en.uiId)+'">'+equipmentFilterOptions(filters.equipment)+'</select></label><label class="field"><span class="lab">Grupo muscular</span><select class="txt" data-substitution-filter="muscle" data-kind="workout" data-id="'+esc(en.uiId)+'">'+muscleGroupFilterOptions(filters.muscle)+'</select></label></div><select class="txt" data-workout-substitution data-ei="'+ei+'" aria-label="Cambiar ejercicio solo para este entrenamiento"><option value="'+esc(baseExId)+'"'+(en.exId===baseExId?' selected':'')+'>'+esc(substitutionExerciseLabel(baseExId))+'</option>'+filtered.map(function(id){return '<option value="'+esc(id)+'"'+(en.exId===id?' selected':'')+'>'+esc(substitutionExerciseLabel(id))+'</option>';}).join('')+'</select><span class="small muted">'+(filtered.length?filtered.length+' alternativa'+(filtered.length===1?'':'s')+' con estos filtros':'No hay alternativas con estos filtros')+'</span></div>';
      })()
    : '';
  var pendingSubstitution=S.pendingSubstitution&&S.pendingSubstitution.entryId===en.uiId;
  if(pendingSubstitution){
    var pendingTarget=exById(S.pendingSubstitution.exerciseId);
    var formatChanged=pendingTarget&&!!ex.unilateral!==!!pendingTarget.unilateral;
    substitutionHtml+='<div class="workout-substitution-confirm"><p class="small">'+
      (formatChanged?'La alternativa cambia de '+(ex.unilateral?'unilateral':'bilateral')+' a '+(pendingTarget.unilateral?'unilateral':'bilateral')+'. ':'')+
      'Al cambiar se limpiarán los valores cargados o anotados y el temporizador de este bloque. La rutina original se conservará. ¿Continuar?</p><div class="row"><button class="btn danger sm" data-act="substitution-confirm">Cambiar y limpiar series</button><button class="btn ghost sm" data-act="substitution-cancel">Cancelar</button></div></div>';
  }
  var previousForFill = previousExerciseEntry(en.exId, S.profile.settings.previousExerciseScope, S.draft.routineId);
  var quickFillAvailable = !!previousForFill && previousForFill.sets.some(function(set){ return countsForProgress(set) && validWeight(set.w) && validReps(set.r); });
  var copyWeightAvailable=en.rows.filter(isWorkSet).length>1;
  var quickFillButtons=[];
  if(quickFillAvailable) quickFillButtons.push('<button class="btn ghost sm" data-act="fill-previous-load" data-ei="' + ei + '">Usar último peso</button>');
  if(copyWeightAvailable) quickFillButtons.push('<button class="btn ghost sm" data-act="copy-first-weight" data-ei="' + ei + '">' +
    (ex.unilateral?'Copiar pesos por lado':'Copiar peso a series sin tocar')+'</button>');
  var quickFillHtml=quickFillButtons.length?'<div class="quick-fill-bar">'+quickFillButtons.join('')+'</div>':'';
  var workIndex = 0;
  var rows = en.rows.map(function(r, ri){
    ensureRowMode(r, ex.unilateral);
    var type = setType(r);
    var wi = workIndex;
    var progresses=countsForProgress(r);
    if(progresses) workIndex++;
    var rowEffort=Number.isFinite(Number(r.targetRir))?Number(r.targetRir):effortTarget(ex,wi,S.profile.settings);
    var effPh = type !== 'warmup' ? fmt(mode === 'rpe' ? 10-rowEffort : rowEffort) : '';
    var tgt = Number(r.targetMin)|| (progresses&&p.target&&p.target[wi]!==undefined?p.target[wi]:'reps');
    var previousMatch=progresses?previousWorkSet(en.exId,wi,ex.unilateral):null;
    var options = Object.keys(SET_TYPES).map(function(key){
      return '<option value="' + key + '"' + (type === key ? ' selected' : '') + '>' + SET_TYPES[key] + '</option>';
    }).join('');
    var fields = ex.unilateral ? '<div class="set-fields unilateral-fields">' + ['right','left'].map(function(side){
      var sideData = r[side], name = side === 'right' ? 'derecho' : 'izquierdo';
      var sideTarget = progresses && p.sidePlans && p.sidePlans[side] && p.sidePlans[side].target[wi] !== undefined
        ? String(p.sidePlans[side].target[wi]) : tgt;
      return '<div class="side-inputs"><span class="side-label">' + (side === 'right' ? 'Der.' : 'Izq.') + '</span>' +
        '<label class="set-input"><span>Peso · ' + weightUnitLabel() + '</span><div class="stepper"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="w" data-direction="-1" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Bajar peso">−</button><input class="in" data-f="w" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="—" aria-label="Peso (' + weightUnitLabel() + ') lado ' + name + ', serie ' + (ri+1) + '" value="' + esc(weightInput(sideData.w)) + '"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="w" data-direction="1" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Subir peso">+</button></div></label>' +
        '<label class="set-input"><span>Reps</span><div class="stepper"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="r" data-direction="-1" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Bajar repeticiones">−</button><input class="in" data-f="r" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" inputmode="numeric" enterkeyhint="next" autocomplete="off" placeholder="' + esc(sideTarget) + '" aria-label="Repeticiones lado ' + name + ', serie ' + (ri+1) + '" value="' + esc(sideData.r) + '"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="r" data-direction="1" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Subir repeticiones">+</button></div></label>' +
        '<label class="set-input"><span>' + effLab + '</span><input class="in" data-f="e" data-side="' + side + '" data-ei="' + ei + '" data-ri="' + ri + '" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="' + effPh + '" aria-label="' + effLab + ' lado ' + name + ', serie ' + (ri+1) + '" value="' + esc(effDisplay(sideData)) + '">' + effortQuickHtml(ei,ri,side,mode,sideData.rir) + '</label></div>';
    }).join('') + '</div>' : '<div class="set-fields"><label class="set-input"><span>Peso · ' + weightUnitLabel() + '</span><div class="stepper"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="w" data-direction="-1" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Bajar peso">−</button><input class="in" data-f="w" data-ei="' + ei + '" data-ri="' + ri + '" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="—" aria-label="Peso (' + weightUnitLabel() + ') de la serie ' + (ri+1) + '" value="' + esc(weightInput(r.w)) + '"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="w" data-direction="1" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Subir peso">+</button></div></label>' +
      '<label class="set-input"><span>Reps</span><div class="stepper"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="r" data-direction="-1" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Bajar repeticiones">−</button><input class="in" data-f="r" data-ei="' + ei + '" data-ri="' + ri + '" inputmode="numeric" enterkeyhint="next" autocomplete="off" placeholder="' + esc(tgt) + '" aria-label="Repeticiones de la serie ' + (ri+1) + '" value="' + esc(r.r) + '"><button type="button" class="stepper-btn" data-act="adjust-set" data-field="r" data-direction="1" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Subir repeticiones">+</button></div></label>' +
      '<label class="set-input"><span>' + effLab + '</span><input class="in" data-f="e" data-ei="' + ei + '" data-ri="' + ri + '" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="' + effPh + '" aria-label="' + effLab + ' de la serie ' + (ri+1) + '" value="' + esc(effDisplay(r)) + '">' + effortQuickHtml(ei,ri,'',mode,r.rir) + '</label></div>';
    return '<div class="set' + (ex.unilateral ? ' set-unilateral' : '') + ' set-type-' + esc(type) + (type === 'warmup' ? ' is-warm' : '') + (r.restTriggered ? ' is-complete' : '') + (ri===currentSetIndex?' is-current':'') + '" data-ri="' + ri + '" data-current-set="' + (ri===currentSetIndex?'true':'false') + '"' + (ri===currentSetIndex?' role="group" aria-label="Siguiente serie pendiente, serie '+(ri+1)+'" tabindex="-1"':'') + '>' +
      '<span class="n">' + (ri+1) + '</span><span class="set-compact-summary">' + (ex.unilateral ? esc(weightInput(r.right.w)) + ' / ' + esc(weightInput(r.left.w)) + ' · ' + esc(r.right.r) + ' / ' + esc(r.left.r) : esc(weightInput(r.w)) + ' · ' + esc(r.r)) + (ex.unilateral ? '' : (String(r.rir).trim() !== '' ? ' · ' + esc(effDisplay(r)) : '')) + ' ✓</span>' + fields +
      '<button class="icon" data-act="rm-set" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Quitar serie ' + (ri+1) + '">×</button>' +
      '<label class="set-type-label"><span>Tipo de serie</span><select class="set-type" data-set-type="1" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Tipo de serie ' + (ri+1) + '">' + options + '</select></label>' +
      (progresses ? previousReferenceHtml(en.exId, wi, ex.unilateral, previousMatch) : '') +
      (r.restTriggered
        ? '<button class="set-finish set-finish-done" data-act="undo-finish-set" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Deshacer fin de la serie ' + (ri+1) + '"><span aria-hidden="true">✓</span> Hecha · deshacer</button>'
        : '<button class="btn ghost sm set-finish" data-act="finish-set" data-ei="' + ei + '" data-ri="' + ri + '"' +
          (!rowComplete(r, ex.unilateral) ? ' disabled' : '') + '>Terminar serie</button>') +
      (progresses?completedComparisonHtml(r,previousMatch,ex.unilateral):'')+'</div>';
  }).join('');
  var orderControls = S.draft.entries.length > 1
    ? '<div class="workout-card-tools"><button class="mini" data-act="move-exercise" data-ei="' + ei + '" data-direction="-1"' + (ei === 0 ? ' disabled' : '') + ' aria-label="Mover ' + esc(ex.name) + ' arriba" title="Mover arriba">↑</button>' +
      '<button class="mini" data-act="move-exercise" data-ei="' + ei + '" data-direction="1"' + (ei === S.draft.entries.length - 1 ? ' disabled' : '') + ' aria-label="Mover ' + esc(ex.name) + ' abajo" title="Mover abajo">↓</button></div>'
    : '';
  var secondaryActions='<details class="workout-card-menu"><summary class="mini" aria-label="Más acciones" title="Más acciones">⋮</summary><div class="workout-card-menu-panel">'+
    orderControls+
    '<button class="btn ghost sm" data-act="toggle-cfg" data-ei="' + ei + '" aria-expanded="' + (S.openCfg === en.exId ? 'true' : 'false') + '">Ajustar progresión</button>'+
    '<button class="btn ghost sm" data-act="rm-ex" data-ei="' + ei + '" aria-label="Quitar ' + esc(ex.name) + ' de hoy">Quitar ejercicio</button>'+
    '</div></details>';
  return '<section class="card workout-card' + (collapsed ? ' is-collapsed' : '') + (S.simpleWorkoutMode?' workout-card-simple':'') + '" data-ei="' + ei + '">' +
    quickFillHtml +
    '<div class="card-head workout-card-head"><h3 class="workout-card-heading"><button class="workout-card-toggle" data-act="toggle-entry" data-ei="' + ei + '" aria-expanded="' + (!collapsed) + '">' +
    '<span class="workout-card-title"><span class="workout-card-name">' + esc(ex.name) + '</span><span class="workout-muscle-summary">Músculos: ' + esc(exerciseMuscleSummary(ex)) + '</span><span class="workout-progress">' + completedSets + '/' + targetSets + ' series</span>' + (collapsed ? '<span class="workout-card-summary">' + esc(collapsedSummary) + '</span>' : '') + '</span>' +
    '<span class="workout-card-chevron" aria-hidden="true">' + (collapsed ? '▸' : '▾') + '</span></button></h3>' +
    '<div class="workout-card-actions">' + secondaryActions + '</div></div>' +
    substitutionHtml +
    (collapsed ? '' : '<div class="workout-card-body">' + previousWorkoutSummaryHtml(p) + goalHtml(ex,p) +
    '<button class="workout-calculator-trigger" data-act="open-loading-calculator" data-ei="' + ei + '"><span aria-hidden="true">＋</span><span><strong>Calculadora de discos</strong><small>'+esc(calculatorHint)+'</small></span><span aria-hidden="true">›</span></button>' +
    '<div class="sets">' + rows + '</div>' + setValidationWarningsHtml(en) +
    '<details class="workout-help"><summary>Ayuda con las series</summary><p class="hint">' + (ex.unilateral
      ? 'Cada ronda registra ambos lados. Cuenta como una serie cuando completaste derecho e izquierdo; la progresión espera que ambos lados cumplan el objetivo. '
      : 'Las series de trabajo cuentan para volumen; solo las que marques como guía cuentan para la progresión. ') +
      'Cada tramo de drop set se registra en su propia fila y los objetivos quedan guardados en la secuencia del ejercicio. Puedes corregir los campos después de marcar una serie como hecha; «Hecha · deshacer» la reabre y × la quita con opción de deshacer.</p></details>' +
    '<div class="row"><button class="btn ghost sm" data-act="add-set" data-ei="' + ei + '">+ Serie</button>' +
    '<button class="btn ghost sm" data-act="repeat-set" data-ei="' + ei + '">Copiar última serie</button>' +
    '</div>' +
    (S.openCfg === en.exId ? cfgPanel(en, ei) : '') +
    '<div class="live" id="live-' + ei + '">' + liveHtml(ei) + '</div></div>') + '</section>';
}
function cfgPanel(en, ei){
  var ex = effEx(en);
  var warmCfg = warmupSettings(ex);
  var rt = en.cfg && S.draft.routineId && S.profile.routines[S.draft.routineId];
  var f = function(key, label, val){
    var weightSetting=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(key);
    return '<div class="field"><label class="lab" for="hc-' + key + '-' + ei + '">' + label + '</label><input id="hc-' + key + '-' + ei + '" class="txt" inputmode="decimal" data-hc="' + key + '" data-ei="' + ei + '" value="' + esc(weightSetting?weightInput(val):String(val).replace('.', ',')) + '">' + weightSettingHelpHtml(key) + '</div>';
  };
  return '<div class="goal"><div class="fields">' + f('inc', 'Salto de progresión (' + weightUnitLabel() + ')', ex.inc) + f('loadStep', 'Peso disponible cada (' + weightUnitLabel() + ')', exerciseLoadStep(ex)) + f('maxProgressIncrease', 'Salto máximo aceptable (' + weightUnitLabel() + ', 0 = sin límite)', Number(ex.maxProgressIncrease)||0) +
    '<div class="field"><label class="lab" for="hc-progressionMode-' + ei + '">Estrategia de progresión</label><select id="hc-progressionMode-' + ei + '" class="txt" data-hc="progressionMode" data-ei="' + ei + '"><option value="double"' + (ex.progressionMode === 'weight' ? '' : ' selected') + '>Doble: sumar reps y luego peso</option><option value="weight"' + (ex.progressionMode === 'weight' ? ' selected' : '') + '>Peso primero: subir al cumplir el mínimo de reps</option></select></div>' +
    '<div class="field"><label class="lab" for="hc-warmupMode-' + ei + '">Peso de aproximación</label><select id="hc-warmupMode-' + ei + '" class="txt" data-hc="warmupMode" data-ei="' + ei + '"><option value="auto"' + (warmCfg.warmupMode === 'auto' ? ' selected' : '') + '>Calcular automáticamente</option><option value="manual"' + (warmCfg.warmupMode === 'manual' ? ' selected' : '') + '>Anotar manualmente</option></select></div>' +
    f('warmupStep', 'Incremento para redondear (' + weightUnitLabel() + ')', warmCfg.warmupStep) +
    '<div class="field"><label class="lab" for="hc-unilateral-' + ei + '">Ejecución</label><select id="hc-unilateral-' + ei + '" class="txt" data-hc="unilateral" data-ei="' + ei + '"><option value="false"' + (ex.unilateral ? '' : ' selected') + '>Bilateral</option><option value="true"' + (ex.unilateral ? ' selected' : '') + '>Unilateral · ambos lados</option></select></div></div>' +
    '<p class="small muted">' + (rt ? 'Estos ajustes solo cambian el entreno de hoy. Al terminar puedes actualizar «' + esc(rt.name) + '» o conservar su configuración.' : 'Se guardan en este ejercicio y valen para tus próximos entrenos.') +
    ' El redondeo de aproximaciones es hacia abajo; el peso disponible se usa para ajustar las recomendaciones de progresión.</p></div>';
}
function applyEntryCfg(ei, key, v, k){
  var en = S.draft.entries[ei]; if(!en) return;
  var ex=effEx(en);
  var c=Object.assign({},ex,{loadStep:exerciseLoadStep(ex),setPlan:setPlanFor(ex)},warmupSettings(ex));
  syncSetPlanConfig(c);
  if(key === 'inc') c.inc = Math.min(25, Math.max(0.25, v));
  if(key === 'loadStep') c.loadStep = Math.min(100, Math.max(0.05, v));
  if(key === 'maxProgressIncrease') c.maxProgressIncrease = Math.min(100, Math.max(0, v));
  if(key === 'progressionMode') c.progressionMode = v === 'weight' ? 'weight' : 'double';
  if(key === 'warmupStep') c.warmupStep = Math.min(100, Math.max(0.05, v));
  if(key === 'warmupMode') c.warmupMode = v;
  if(key === 'unilateral') c.unilateral = !!v;
  if(en.cfg){
    en.cfg = c;
  } else {
    Object.assign(exById(en.exId), clone(c));
  }
  en.rows.forEach(function(row){ ensureRowMode(row, c.unilateral); });
  syncAutoWarmupWeights(en, effEx(en));
  if(!en.cfg) Store.saveProfile();
  saveDraft(); render();
}

/* ---------- selector de ejercicio ---------- */
function pickerList(raw, mode){
  var q = normalizeExerciseAlias(raw);
  var pa = mode === 'routine' ? 'rpick' : 'pick', ca = mode === 'routine' ? 'rcreate' : 'create';
  var inDraft = {};
  if(mode === 'routine') (S.redit ? S.redit.items : []).forEach(function(e){ inDraft[e.exId] = 1; });
  else S.draft.entries.forEach(function(e){ inDraft[e.exId] = 1; });
  var all = Object.keys(S.profile.exercises).map(function(k){ return S.profile.exercises[k]; });
  var matchesQuery = function(value){ return !q || normalizeExerciseAlias(value).indexOf(q) !== -1; };
  var mine = all.filter(function(e){
    if(e.archived || inDraft[e.id]) return false;
    var match = catalogExerciseMatch(e.name);
    return matchesQuery(e.name) || (match && (matchesQuery(match.name) || (match.aliases || []).some(matchesQuery)));
  }).sort(function(a,b){ return a.name.localeCompare(b.name, 'es'); });
  var ownedCatalog = {};
  all.forEach(function(e){
    if(e.archived) return;
    if(e.catalogId) ownedCatalog[e.catalogId] = 1;
    var match = catalogExerciseMatch(e.name);
    if(match) ownedCatalog[match.id] = 1;
  });
  var lib = EXERCISE_CATALOG.filter(function(entry){ return !ownedCatalog[entry.id]; }).map(function(entry){
    var defaults = catalogExerciseDefaults(entry.name);
    return Object.assign({name:entry.name, aliases:entry.aliases || []}, defaults || {});
  }).filter(function(entry){
    return matchesQuery(entry.name) || (entry.aliases || []).some(matchesQuery);
  });
  var queryCatalogMatch = catalogExerciseMatch(raw);
  var out = '';
  var mm = mine, ll = lib;
  if(mm.length){
    out += '<div class="pk-group">Tus ejercicios</div>' + mm.map(function(e){
      return '<button class="pk" data-act="' + pa + '" data-id="' + esc(e.id) + '"><span class="t">' + esc(e.name) + '</span><span class="s">' + e.sets + '×' + e.min + '–' + e.max + '</span></button>';
    }).join('');
  }
  if(ll.length){
    out += '<div class="pk-group">Sugeridos</div>' + ll.map(function(l){
      var isExactCatalogMatch=queryCatalogMatch&&queryCatalogMatch.id===l.catalogId;
      var title=isExactCatalogMatch?'Usar '+l.name:l.name;
      return '<button class="pk" data-act="' + pa + '" data-lib="' + esc(l.name) + '"><span class="t">' + esc(title) + '</span><span class="s">' + l.sets + '×' + l.min + '–' + l.max + ' · ' + esc(simpleMuscleSummaryName(l.muscle)) + '</span></button>';
    }).join('');
  }
  var exact = all.some(function(e){ return !e.archived && normalizeExerciseAlias(e.name) === q; }) ||
    !!queryCatalogMatch;
  if(q && !exact){
    var detected = catalogExerciseDefaults(raw);
    var createDetail = detected ? detected.sets + '×' + detected.min + '–' + detected.max + ' · ' + simpleMuscleSummaryName(detected.muscle) + ' · músculos sugeridos' : '3×8–12 · asigna los músculos después';
    out = '<button class="pk create" data-act="' + ca + '" data-name="' + esc(raw.trim()) + '"><span class="t">Crear «' + esc(raw.trim()) + '»</span><span class="s">' + esc(createDetail) + '</span></button>' + out;
  }
  return out || '<div class="pk-group">Escribe el nombre del ejercicio</div>';
}
function pickerHtml(mode){
  return '<div class="card picker"><label class="lab" for="pk-q">Añadir ejercicio</label>' +
    '<input id="pk-q" class="txt" type="text" autocomplete="off" placeholder="Buscar o crear, por ejemplo Press banca">' +
    '<div class="pk-list" id="pk-list">' + pickerList('', mode) + '</div>' +
    '<button class="btn ghost sm" data-act="picker-close">Cancelar</button></div>';
}
function lastDate(exId){ var h = entriesFor(exId); return h.length ? h[h.length-1].date : ''; }

/* ---------- vistas ---------- */
function loadingView(){
  return '<div class="app-loading" role="status" aria-label="Cargando tu registro">' +
    '<div class="loading-heading"><span class="loading-mark" aria-hidden="true"></span><span>Cargando tu registro</span></div>' +
    '<div class="loading-card"><span></span><span></span><span></span></div>' +
    '<div class="loading-card loading-card-short"><span></span><span></span></div>' +
    '</div>';
}
function savedHtml(){
  if(!S.justSaved) return '';
  var session = S.justSaved.session, stats = sessionStats(session);
  var exercises = session.entries.map(function(entry){
    var ex = exById(entry.exId);
    if(!ex) return '';
    var effective=entryEffectiveSets(entry);
    var reps = entry.sets.reduce(function(total, set){ return total + (setType(set) !== 'warmup' ? set.r : 0); }, 0);
    return '<div class="suggest"><div><div class="nm">' + esc(ex.name) + '</div><div class="small muted">' +
      effective + ' serie' + (effective === 1 ? '' : 's') + (effective === 1 ? ' efectiva' : ' efectivas') + (entry.unilateral ? ' · por lado' : '') +
      ' · ' + reps + ' reps registradas</div><div class="small">' + esc(setsText(entry.sets, true)) + '</div>'+entryTypeBreakdownHtml(entry,session.date)+'</div></div>';
  }).join('');
  var items = S.justSaved.next.map(function(it){
    if(!exById(it.exId)) return '';
    var ex = Object.assign({}, exById(it.exId), it.cfg || {});
    var p = planFor(ex); if(p.status === 'nuevo') return '';
    return '<div class="suggest"><div><div class="nm">' + esc(ex.name) + '</div><div class="small muted">' + esc(p.displayTarget || (weightText(p.nextW) + ' × ' + p.target.join(' · '))) + '</div></div>' + chip(p.status) + '</div>';
  }).join('');
  return '<section class="card workout-summary"><div class="card-head"><div><h3 tabindex="-1" data-workout-summary-heading>Resumen del entreno</h3><p class="small muted">' + esc(dFmt(session.date, {weekday:'long', day:'numeric', month:'long'})) + '</p></div><button class="icon" data-act="dismiss-saved" aria-label="Cerrar resumen">×</button></div>' +
    '<div class="summary-stats"><div><strong>' + formatDuration(session.durationMs || 0) + '</strong><span>Duración</span></div>' +
      '<div><strong>' + session.entries.length + '</strong><span>Ejercicios</span></div>' +
      '<div><strong>' + stats.effectiveSets + '</strong><span>Series efectivas</span></div>' +
      '<div><strong>' + stats.reps + '</strong><span>Reps sin aproximaciones</span></div>' +
      '<div><strong>' + volumeText(stats.volume) + ' ' + weightUnitLabel() + '·reps</strong><span>Carga × reps · sin aproximaciones</span></div></div>' +
    '<div class="list"><p class="sec-title">Lo que hiciste</p>' + exercises + '</div>' +
    '<div class="list"><p class="sec-title">Objetivo para la próxima sesión</p>' +
      (items || '<p class="small muted">Registra otro entreno para obtener sugerencias.</p>') + '</div></section>';
}
function recentSessionDetailsHtml(session){
  var entries=session.entries.map(function(entry){
    var exercise=exById(entry.exId);
    if(!exercise) return '';
    var configured=Object.assign({},exercise,entry.cfg||{}), plan=planFor(configured);
    var target=plan.status==='nuevo'?'Aún sin recomendación':(plan.displayTarget||weightText(plan.nextW)+' × '+plan.target.join(' · '));
    return '<article class="home-recent-entry"><div><strong>'+esc(exercise.name)+'</strong><span class="small muted">'+entryEffectiveSets(entry)+' series efectivas'+(entry.unilateral?' por lado':'')+'</span></div>'+
      '<p class="home-recent-set-detail">'+esc(setsText(entry.sets,true))+'</p>'+
      '<p class="home-recent-target"><span>Próximo objetivo</span>'+chip(plan.status)+'<strong>'+esc(target)+'</strong></p></article>';
  }).join('');
  return '<details class="home-recent-details"><summary>Ver series, reps, esfuerzo y próximos objetivos</summary><div class="home-recent-entry-list">'+
    (entries||'<p class="small muted">No hay detalle de ejercicios para esta sesión.</p>')+'</div></details>';
}
function nextProgramRoutine(){
  var program=S.profile.activeProgramId&&S.profile.programs[S.profile.activeProgramId];
  if(!program) return null;
  return Engine.programRecommendation(program,routineList(),S.sessions);
}
function activePlanControlsHtml(program){
  var programs=Object.keys(S.profile.programs||{}).map(function(id){return S.profile.programs[id];})
    .sort(function(a,b){return a.name.localeCompare(b.name,'es');});
  var routines=routineList().slice().sort(function(a,b){return a.name.localeCompare(b.name,'es');});
  var selected=S.profile.activeProgramId?'program:'+S.profile.activeProgramId:
    S.profile.activeRoutineId?'routine:'+S.profile.activeRoutineId:'';
  var options='<option value="">Sin plan activo</option>'+
    programs.map(function(item){return '<option value="program:'+esc(item.id)+'"'+(selected==='program:'+item.id?' selected':'')+'>Programa · '+esc(item.name)+'</option>';}).join('')+
    routines.map(function(item){return '<option value="routine:'+esc(item.id)+'"'+(selected==='routine:'+item.id?' selected':'')+'>Rutina · '+esc(item.name)+'</option>';}).join('');
  var sequence=program?Engine.orderedProgramRoutines(program,routines):[];
  var recommendation=program&&Engine.programRecommendation(program,routines,S.sessions);
  var nextRoutineId=recommendation&&recommendation.routine.id;
  var sequenceHtml=program&&sequence.length?'<div class="home-plan-sequence"><strong>Rutinas del programa</strong>'+
    '<ol>'+sequence.map(function(routine){return '<li><span>'+esc(routine.name)+'</span><button class="btn ghost sm" data-act="rut-start" data-id="'+esc(routine.id)+'">'+(routine.id===nextRoutineId?'Siguiente · empezar':'Empezar')+'</button></li>';}).join('')+'</ol></div>':'';
  return '<details class="home-plan-controls"><summary>Cambiar plan o elegir otro día</summary>'+
    '<label class="field"><span class="lab">Plan activo</span><select class="txt" data-active-plan>'+options+'</select></label>'+
    (selected?'<button class="btn ghost sm" data-act="plan-deactivate">Desactivar plan</button>':'')+sequenceHtml+
    '</details>';
}
function activeTrainingPlanHtml(){
  var next=nextProgramRoutine(),activeRoutine=S.profile.activeRoutineId&&S.profile.routines[S.profile.activeRoutineId];
  if(next) return '<section class="home-active-plan"><div class="home-next-routine"><div><span class="home-eyebrow">Programa activo · '+esc(next.program.name)+'</span><strong>'+esc(next.routine.name)+'</strong><small>'+(next.current?'Siguiente después de '+esc(next.current.routineName||next.current.routineId):'Primera rutina del programa')+'</small></div>'+
    '<button class="btn ghost sm" data-act="rut-detail" data-id="'+esc(next.routine.id)+'">Ver rutina</button></div>'+activePlanControlsHtml(next.program)+'</section>';
  if(S.profile.activeProgramId){
    var activeProgram=S.profile.programs[S.profile.activeProgramId];
    return '<section class="home-active-plan"><div class="home-next-routine"><div><span class="home-eyebrow">Programa activo</span><strong>'+esc((activeProgram||{}).name||'Programa')+'</strong><small>Añade una rutina y define su secuencia en Biblioteca.</small></div><button class="btn ghost sm" data-act="program-open" data-id="'+esc(S.profile.activeProgramId)+'">Ver programa</button></div>'+activePlanControlsHtml(activeProgram)+'</section>';
  }
  if(activeRoutine) return '<section class="home-active-plan"><div class="home-next-routine"><div><span class="home-eyebrow">Rutina activa</span><strong>'+esc(activeRoutine.name)+'</strong><small>Repite esta rutina cuando quieras; el progreso se calcula por ejercicio.</small></div>'+
    '<button class="btn ghost sm" data-act="rut-detail" data-id="'+esc(activeRoutine.id)+'">Ver rutina</button></div>'+activePlanControlsHtml(null)+'</section>';
  return '<section class="home-active-plan"><div class="home-plan-empty"><span>No hay un plan activo</span></div>'+activePlanControlsHtml(null)+'</section>';
}
function moveProgramRoutine(programId,routineId,direction){
  var program=S.profile.programs[programId],sequence=Engine.orderedProgramRoutines(program,routineList());
  var from=sequence.findIndex(function(routine){return routine.id===routineId;}),to=from+direction;
  if(from<0||to<0||to>=sequence.length) return false;
  var ids=sequence.map(function(routine){return routine.id;}),moved=ids.splice(from,1)[0];
  ids.splice(to,0,moved);program.routineOrder=ids;
  Store.saveProfile();return true;
}
function recentSessionPreview(session){
  return session.entries.slice(0,3).map(function(entry){
    var values=entry.sets.filter(function(set){return setType(set)!=='warmup'&&setType(set)!=='drop';});
    var reps=values.reduce(function(total,set){return total+(Number(set.r)||0);},0);
    return '<span class="home-recent-exercise"><strong>'+esc(exName(entry.exId))+'</strong><small>'+entryEffectiveSets(entry)+' series · '+reps+' reps'+(entry.unilateral?' totales, ambos lados':'')+'</small></span>';
  }).join('')+(session.entries.length>3?'<span class="home-recent-more">+'+(session.entries.length-3)+' ejercicios más</span>':'');
}
function sessionStats(session){
  var stats = {effectiveSets:0, reps:0, volume:0};
  session.entries.forEach(function(entry){
    stats.effectiveSets += entryEffectiveSets(entry);
    entry.sets.forEach(function(set){
      if(setType(set) !== 'warmup' && validWeight(set.w) && set.r > 0) stats.reps += set.r;
    });
    stats.volume += entryVolume(entry, session.date);
  });
  return stats;
}
function entryTypeBreakdownHtml(entry, sessionDate){
  var ex=exById(entry.exId), sets=ex?effectiveSetsFor(ex,entry.sets,sessionDate):entry.sets, groups={};
  sets.forEach(function(set){
    if(!set||setType(set)==='warmup'||!validWeight(set.w)||!validReps(set.r)) return;
    if(!groups[setType(set)]) groups[setType(set)]=[];
    groups[setType(set)].push(set);
  });
  var parts=Object.keys(groups).map(function(type){
    var volume=Engine.entryVolume(groups[type],SobrecargaEngine.isUnilateralEntry(entry));
    return (SET_TYPES[type]||type)+': '+volumeText(volume)+' '+weightUnitLabel()+'·reps';
  });
  return parts.length?'<small class="history-type-volume">Volumen por tipo · '+esc(parts.join(' · '))+'</small>':'';
}
function entryVolume(entry, sessionDate){
  var ex = exById(entry.exId);
  var sets = ex ? effectiveSetsFor(ex, entry.sets, sessionDate) : entry.sets;
  return SobrecargaEngine.entryVolume(sets,SobrecargaEngine.isUnilateralEntry(entry));
}
function entryEffectiveSets(entry){
  return SobrecargaEngine.countEffectiveSets(entry.sets,SobrecargaEngine.isUnilateralEntry(entry));
}
function muscleRecoverySummary(today){
  var summary={}, start=parseISO(today);
  start.setDate(start.getDate()-6);
  var startDate=iso(start);
  S.sessions.forEach(function(session){
    if(!session.date || session.date>today) return;
    var days=Math.floor((Date.parse(session.date+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/-86400000);
    session.entries.forEach(function(entry){
      var count=entryEffectiveSets(entry);
      if(!count) return;
      var effective=entry.sets.filter(SobrecargaEngine.isEffectiveSet);
      var efforts=effective.map(function(set){return Number(set.rir);}).filter(Number.isFinite);
      var averageRir=efforts.length?efforts.reduce(function(total,value){return total+value;},0)/efforts.length:null;
      var effortFactor=averageRir===null?1:Math.max(0.7,Math.min(1.3,1+(2-averageRir)*0.1));
      var ageFactor=days<=6?Math.pow(0.5,days/3):0;
      var factors=SobrecargaEngine.groupFactors(muscleAssignments(exById(entry.exId)||{}));
      Object.keys(factors).forEach(function(group){
        if(group==='unassigned') return;
        if(!summary[group]) summary[group]={load:0,lastStimulus:null};
        if(!summary[group].lastStimulus || session.date>summary[group].lastStimulus) summary[group].lastStimulus=session.date;
        summary[group].load+=count*factors[group]*effortFactor*ageFactor;
      });
    });
  });
  Object.keys(S.profile.recoveryRatings||{}).forEach(function(group){
    if(group!=='unassigned' && !summary[group]) summary[group]={load:0,lastStimulus:null};
  });
  return summary;
}
function recoveryRatingLabel(level){
  return ({1:'Me siento recuperado',2:'Algo cansado',3:'Muy fatigado'})[Number(level)]||'Sin autoevaluación';
}
function recoveryEstimateLabel(load){
  return load>=4?'Alta':(load>=1.5?'Moderada':(load>0?'Baja':'Ninguna reciente'));
}
function recoveryHtml(){
  var today=iso(new Date()), summary=muscleRecoverySummary(today);
  var groups=Object.keys(summary).sort(function(a,b){
    return summary[b].load-summary[a].load || (MUSCLE_GROUPS[a]||a).localeCompare(MUSCLE_GROUPS[b]||b,'es');
  });
  var rows=groups.map(function(group){
    var item=summary[group], rating=S.profile.recoveryRatings[group];
    var days=item.lastStimulus===null?null:Math.max(0,Math.floor((Date.parse(today+'T00:00:00Z')-Date.parse(item.lastStimulus+'T00:00:00Z'))/86400000));
    var stimulus=days===null?'Sin estímulo registrado':(days===0?'Último estímulo: hoy':(days===1?'Último estímulo: ayer':'Último estímulo: hace '+days+' días'));
    var hasRecentStimulus=days!==null&&days<7;
    var estimateLevel=hasRecentStimulus?(item.load>=4?'high':(item.load>=1.5?'moderate':'low')):'none';
    var estimateLabel=hasRecentStimulus?recoveryEstimateLabel(item.load):(days===null?'Sin datos suficientes':'Sin carga reciente');
    var estimateDetail=hasRecentStimulus
      ? fmt1(item.load)+' series equivalentes recientes'
      : (days===null?'No hay series efectivas asignadas a este músculo.':'No se registran series efectivas de este músculo en los últimos 7 días.');
    var selected=rating&&rating.date===today?rating.level:'';
    return '<article class="recovery-muscle"><div class="recovery-muscle-head"><strong>'+esc(MUSCLE_GROUPS[group]||group)+'</strong></div>'+
      '<div class="recovery-estimate" data-level="'+estimateLevel+'"><span class="lab">Carga estimada · últimos 7 días</span><strong>'+esc(estimateLabel)+'</strong><small>'+esc(estimateDetail)+'</small></div>'+
      '<div class="recovery-self"><label class="field"><span class="lab">Tu sensación · autoevaluación de hoy</span><select class="txt" data-recovery-group="'+esc(group)+'"><option value="">Aún no evaluado hoy</option><option value="1"'+(selected===1?' selected':'')+'>Me siento recuperado</option><option value="2"'+(selected===2?' selected':'')+'>Algo cansado</option><option value="3"'+(selected===3?' selected':'')+'>Muy fatigado</option></select></label>'+
      (rating&&rating.date!==today?'<small class="muted">Última vez: '+esc(recoveryRatingLabel(rating.level))+' · '+esc(dFmt(rating.date))+'</small>':'')+'</div>'+
      '<small class="muted recovery-stimulus">'+esc(stimulus)+'</small>'+
      '</article>';
  }).join('');
  return '<section class="recovery-panel"><div><h3>Carga muscular y sensación</h3><p class="small muted">Estimación de los últimos 7 días hasta hoy; no mide la recuperación fisiológica. Tu sensación es subjetiva, se registra por separado y ninguna de las dos decide si debes entrenar.</p></div>'+
    (rows?'<div class="recovery-grid">'+rows+'</div>':'<p class="home-weekly-note">Registra series efectivas y asigna músculos a tus ejercicios para ver su carga reciente.</p>')+
    '<details class="volume-help"><summary>Cómo interpretar estos datos</summary><p>La carga suma series efectivas recientes: las secundarias cuentan al 50 %, el esfuerzo registrado ajusta ligeramente el aporte y cada sesión pierde peso estimado con el paso de los días. Como referencia visual, menos de 1,5 series equivalentes es carga baja, de 1,5 a menos de 4 es moderada y 4 o más es alta. Estas etiquetas describen la estimación, no son metas ni una indicación para entrenar o descansar. «Sin carga reciente» o «Sin datos suficientes» no significan que el músculo esté recuperado. La autoevaluación es opcional y no cambia tus recomendaciones de peso.</p></details></section>';
}
function weeklyMuscleSummaryHtml(week){
  var today=iso(new Date()), currentDate=parseISO(today);
  currentDate.setDate(currentDate.getDate()-((currentDate.getDay()+6)%7));
  var weekStart=iso(currentDate);
  var counts = {}, groupCounts = {}, groupDirect = {}, groupIndirect = {};
  week.forEach(function(session){
    session.entries.forEach(function(entry){
      var count = entryEffectiveSets(entry);
      if(!count) return;
      var exercise = exById(entry.exId);
      muscleAssignments(exercise || {}).forEach(function(assignment){
        counts[assignment.id] = (counts[assignment.id] || 0) + count * assignment.factor;
      });
      var perGroup=SobrecargaEngine.groupFactors(muscleAssignments(exercise||{}));
      Object.keys(perGroup).forEach(function(group){
        groupCounts[group]=(groupCounts[group]||0)+count*perGroup[group];
        if(perGroup[group]===1) groupDirect[group]=(groupDirect[group]||0)+count;
        else groupIndirect[group]=(groupIndirect[group]||0)+count;
      });
    });
  });
  var groups = Object.keys(counts).sort(function(a,b){ return counts[b] - counts[a] || MUSCLES[a].localeCompare(MUSCLES[b], 'es'); });
  var groupDetails={};
  groups.forEach(function(id){
    var group=muscleGroupId(id);
    groupDetails[group]=groupDetails[group]||[];
    groupDetails[group].push(id);
  });
  var groupIds=Object.keys(groupCounts).sort(function(a,b){ return groupCounts[b]-groupCounts[a] || MUSCLE_GROUPS[a].localeCompare(MUSCLE_GROUPS[b],'es'); });
  var content = groupIds.length
    ? '<div class="weekly-muscle-list">' + groupIds.map(function(group){
        var details=groupDetails[group];
        var subgroups=details.length>1 ? '<details class="muscle-volume-detail"><summary>Ver subdivisiones</summary>'+details.map(function(id){ return '<div><span>'+esc(MUSCLES[id])+'</span><strong>'+fmt1(counts[id])+' estimadas</strong></div>'; }).join('')+'</details>' : '';
        var directLabel=groupDirect[group]||0;
        var indirectLabel=groupIndirect[group]||0;
        var secondary=' · '+fmt1(indirectLabel)+' series secundarias → '+fmt1(indirectLabel*0.5)+' estimadas';
        return '<div class="weekly-muscle-row"><div><span>' + esc(MUSCLE_GROUPS[group] || group) + '</span><small>' + fmt1(directLabel) + ' series directas' + secondary + (details.length===1 ? ' · '+esc(MUSCLES[details[0]]) : '') + '</small>' + subgroups + '</div><strong>' + fmt1(groupCounts[group]) + ' series equivalentes</strong></div>';
      }).join('') + '</div>'
    : '<p class="home-weekly-note">Aún no hay series efectivas registradas esta semana.</p>';
  var previousGroupValues={};
  for(var weekIndex=1; weekIndex<=4; weekIndex++){
    var range=SobrecargaEngine.comparableWeekRange(today,weekIndex);
    var weekCounts={};
    S.sessions.forEach(function(session){
      if(session.date>=range.start && session.date<=range.end){
        session.entries.forEach(function(entry){
          var count=entryEffectiveSets(entry), ex=exById(entry.exId);
          if(!count) return;
          var assignments=muscleAssignments(ex||{});
          var perGroup=SobrecargaEngine.groupFactors(assignments);
          Object.keys(perGroup).forEach(function(group){ weekCounts[group]=(weekCounts[group]||0)+count*perGroup[group]; });
        });
      }
    });
    groupIds.forEach(function(group){
      previousGroupValues[group]=previousGroupValues[group]||[];
      previousGroupValues[group].push(weekCounts[group]||0);
    });
  }
  var effortByMuscle={};
  week.forEach(function(session){ session.entries.forEach(function(entry){ var ex=exById(entry.exId), id=muscleId(ex||{}); entry.sets.forEach(function(set){ if(!countsForProgress(set)) return; if(set.rir!==null && set.rir!==undefined && isFinite(Number(set.rir))){ effortByMuscle[id]=effortByMuscle[id]||[]; effortByMuscle[id].push(Number(set.rir)); } }); }); });
  var trends=groupIds.slice(0,5).map(function(group){
    var current=groupCounts[group]||0;
    var trend=SobrecargaEngine.compareWeeklyTrend(current,previousGroupValues[group]||[]);
    var efforts=[];
    (groupDetails[group]||[]).forEach(function(id){ efforts=efforts.concat(effortByMuscle[id]||[]); });
    var average=efforts.length?efforts.reduce(function(sum,value){return sum+value;},0)/efforts.length:null;
    var effort=average===null?'':' · esfuerzo registrado '+(average<=1?'alto':average<=2?'moderado':'bajo');
    return '<div class="weekly-muscle-row"><span>'+esc(MUSCLE_GROUPS[group] || group)+'</span><strong>'+esc(trend+effort)+'</strong></div>';
  }).join('');
  return '<section class="weekly-muscles"><div><h3>Series efectivas por músculo</h3><p class="home-weekly-note">Semana actual: '+esc(dFmt(weekStart,{day:'numeric',month:'short'}))+' — '+esc(dFmt(today,{day:'numeric',month:'short'}))+' (lunes a hoy). Las series equivalentes estiman el estímulo muscular; no son carga × repeticiones.</p><details class="volume-help"><summary>Cómo se calcula el volumen y el esfuerzo</summary><p>Las series directas cuentan completas; cada serie secundaria se estima como 0,5. El total equivalente suma ambas contribuciones. Las porciones de un mismo grupo no se duplican. La tendencia compara esta ventana parcial con el promedio de las mismas fechas de las 4 semanas anteriores. El esfuerzo se resume a partir del RIR/RPE guardado; no equivale por sí solo a medir la fatiga o recuperación muscular.</p></details></div>' +
    content + (trends?'<div class="weekly-muscle-list"><p class="small muted">Tendencia frente al promedio de las ventanas semanales comparables anteriores</p>'+trends+'</div>':'') + (counts.unassigned ? '<p class="home-weekly-note">Asigna un grupo muscular desde Biblioteca → Ejercicios para organizar «Sin asignar».</p>' : '') + '</section>';
}
function suggestHtml(){
  var ids = Object.keys(S.profile.exercises).filter(function(k){
    var e = S.profile.exercises[k]; return !e.archived && lastDate(k) && !S.draft.entries.some(function(x){ return x.exId === k; });
  }).sort(function(a,b){ return lastDate(b) < lastDate(a) ? -1 : 1; }).slice(0, 6);
  if(!ids.length) return '';
  return '<div class="list"><p class="sec-title">Retomar desde tu último entreno</p>' + ids.map(function(id){
    var ex = exById(id), p = planFor(ex);
    var goal = p.status === 'nuevo' ? '' : (p.displayTarget || (weightText(p.nextW) + ' × ' + p.target.join(' · ')));
    return '<div class="suggest"><div><div class="nm">' + esc(ex.name) + '</div><div class="small muted">' + goal + '</div></div>' +
      '<div class="line">' + chip(p.status) + '<button class="btn sm" data-act="pick" data-id="' + esc(id) + '" aria-label="Añadir ' + esc(ex.name) + ' a hoy">Añadir</button></div></div>';
  }).join('') + '</div>';
}
function routineList(){
  return Object.keys(S.profile.routines).map(function(k){ return S.profile.routines[k]; })
    .sort(function(a,b){ return a.name.localeCompare(b.name, 'es'); });
}
function routineQuick(){
  var rs = routineList(); if(!rs.length) return '';
  return '<div class="list"><p class="sec-title">Empezar una rutina</p>' + rs.map(function(r){
    return '<div class="suggest"><div><div class="nm">' + esc(r.name) + '</div><div class="small muted">' + r.items.length + ' ejercicio' + (r.items.length === 1 ? '' : 's') + '</div></div>' +
      '<button class="btn sm" data-act="rut-start" data-id="' + esc(r.id) + '">Empezar</button></div>';
  }).join('') + '</div>';
}
function humanDuration(ms){
  var duration=Math.max(0,Number(ms)||0);
  if(duration>0&&duration<60000) return Math.max(1,Math.floor(duration/1000))+' s';
  var minutes = Math.floor(duration / 60000), hours = Math.floor(minutes / 60);
  var rest = minutes % 60;
  return hours ? hours + ' h' + (rest ? ' ' + rest + ' min' : '') : minutes + ' min';
}
function linkSessionRoutine(session,routineId,routines){
  if(!routineId){
    delete session.routineId;delete session.routineName;delete session.programId;
    return true;
  }
  var routine=routines.filter(function(item){return item.id===routineId;})[0];
  if(!routine) return false;
  session.routineId=routine.id;session.routineName=routine.name;
  if(routine.programId) session.programId=routine.programId;
  else delete session.programId;
  return true;
}
function sessionEditorHtml(session){
  var edit = S.sessionEdit;
  var minutes = Math.max(0, Math.floor((Number(session.durationMs) || 0) / 60000));
  var hours = Math.floor(minutes / 60), remainder = minutes % 60;
  var data = edit.session, date = edit.date, editHours = edit.hours, editMinutes = edit.minutes;
  var sessionRoutine=data.routineId&&S.profile.routines[data.routineId];
  var routineOptions='<option value="">Sin rutina ni programa</option>'+routineList().map(function(routine){
    var program=routine.programId&&S.profile.programs[routine.programId];
    return '<option value="'+esc(routine.id)+'"'+(data.routineId===routine.id?' selected':'')+'>'+esc(routine.name+(program?' · '+program.name:''))+'</option>';
  }).join('');
  if(data.routineId&&!sessionRoutine){
    routineOptions+='<option value="'+esc(data.routineId)+'" selected>'+esc((data.routineName||'Rutina eliminada')+' · asociación anterior')+'</option>';
  }
  var setsHtml = data.entries.map(function(entry, entryIndex){
    var exercise = exName(entry.exId);
    var collapsed = edit.collapsedEntries.has(entry);
    var exerciseConfig = S.profile.exercises[entry.exId];
    var rows = entry.sets.map(function(set, setIndex){
      var side = set.side === 'right' ? ' · Der.' : (set.side === 'left' ? ' · Izq.' : '');
      var effort = set.rir === null || set.rir === undefined ? '' : fmt(S.profile.settings.mode === 'rpe' ? 10 - set.rir : set.rir);
      var input = function(field, label, value, mode){
        return '<label class="field session-set-field"><span class="lab">' + label + '</span><input class="in" data-session-edit="' + field + '" data-entry="' + entryIndex + '" data-set="' + setIndex + '" inputmode="' + mode + '" value="' + esc(value === null || value === undefined ? '' : value) + '"' + (edit.saving ? ' disabled' : '') + '></label>';
      };
      var options = Object.keys(SET_TYPES).map(function(key){
        return '<option value="' + key + '"' + (setType(set) === key ? ' selected' : '') + '>' + SET_TYPES[key] + '</option>';
      }).join('');
      var finishControl = set.editorDone
        ? '<button class="set-finish set-finish-done" data-act="session-undo-finish-set" data-entry="' + entryIndex + '" data-set="' + setIndex + '" aria-label="Deshacer fin de la serie ' + (set.pair !== undefined ? set.pair + 1 : setIndex + 1) + '"' + (edit.saving ? ' disabled' : '') + '><span aria-hidden="true">✓</span> Hecha</button>'
        : '<button class="btn ghost sm set-finish" data-act="session-finish-set" data-entry="' + entryIndex + '" data-set="' + setIndex + '"' + (!sessionEditSetCanFinish(entry, set, exerciseConfig) || edit.saving ? ' disabled' : '') + '>Terminar serie</button>';
      return '<div class="session-set-edit" data-entry="' + entryIndex + '" data-set="' + setIndex + '"><strong>Serie ' + (set.pair !== undefined ? set.pair + 1 : setIndex + 1) + esc(side) + '</strong>' +
        input('weight', weightUnitLabel(), weightInput(set.w), 'decimal') + input('reps', 'Reps', set.r, 'numeric') + input('effort', S.profile.settings.mode === 'rpe' ? 'RPE' : 'RIR', effort, 'decimal') +
        '<select class="txt session-set-type" data-session-edit="type" data-entry="' + entryIndex + '" data-set="' + setIndex + '" aria-label="Tipo de serie"' + (edit.saving ? ' disabled' : '') + '>' + options + '</select>' +
        input('rest', 'Descanso s', Number.isFinite(set.restMs) ? Math.round(set.restMs/1000) : '', 'numeric') +
        finishControl + '<button class="btn ghost sm" data-act="session-remove-set" data-entry="'+entryIndex+'" data-set="'+setIndex+'"'+(edit.saving?' disabled':'')+'>Quitar serie</button></div>';
    }).join('');
    var tools='<div class="row"><button class="btn ghost sm" data-act="session-add-set" data-entry="'+entryIndex+'"'+(edit.saving?' disabled':'')+'>Añadir serie</button>' +
      (edit.confirmEntry===entryIndex
        ? '<button class="btn danger sm" data-act="session-remove-exercise-ok" data-entry="'+entryIndex+'"'+(edit.saving?' disabled':'')+'>Confirmar quitar ejercicio</button><button class="btn ghost sm" data-act="session-remove-exercise-cancel"'+(edit.saving?' disabled':'')+'>Cancelar</button>'
        : '<button class="btn ghost sm" data-act="session-remove-exercise" data-entry="'+entryIndex+'"'+(edit.saving?' disabled':'')+'>Quitar ejercicio</button>') + '</div>';
    var replaceOptions='<option value="'+esc(entry.exId)+'">'+esc(exercise)+'</option>'+Object.keys(S.profile.exercises).filter(function(id){return id!==entry.exId && !S.profile.exercises[id].archived;}).map(function(id){return '<option value="'+esc(id)+'">'+esc(S.profile.exercises[id].name)+'</option>';}).join('');
    var replace='<label class="field"><span class="lab">Cambiar ejercicio</span><select class="txt" data-session-replace-exercise data-entry="'+entryIndex+'"'+(edit.saving?' disabled':'')+'>'+replaceOptions+'</select></label>';
    var orderControls='<div class="row"><button class="btn ghost sm" data-act="session-move-exercise" data-entry="'+entryIndex+'" data-direction="-1"'+(entryIndex===0||edit.saving?' disabled':'')+'>↑ Mover arriba</button><button class="btn ghost sm" data-act="session-move-exercise" data-entry="'+entryIndex+'" data-direction="1"'+(entryIndex===data.entries.length-1||edit.saving?' disabled':'')+'>↓ Mover abajo</button></div>';
    return '<div class="session-entry-edit' + (collapsed ? ' is-collapsed' : '') + '" data-entry="' + entryIndex + '">' +
      '<div class="card-head workout-card-head"><h3 class="workout-card-heading"><button class="workout-card-toggle" data-act="session-toggle-entry" data-entry="' + entryIndex + '" aria-expanded="' + (!collapsed) + '">' +
      '<span class="workout-card-title"><span class="workout-card-name">' + esc(exercise) + '</span><span class="workout-progress session-progress">' + sessionEditProgressText(entry, exerciseConfig) + '</span></span>' +
      '<span class="workout-card-chevron" aria-hidden="true">' + (collapsed ? '▸' : '▾') + '</span></button></h3></div>' +
      (collapsed ? '' : '<div class="workout-card-body">' + replace + orderControls + rows + tools + '</div>') + '</div>';
  }).join('');
  var addPicker=edit.addPicker ? '<div class="field"><label class="lab" for="session-add-exercise">Ejercicio</label><select id="session-add-exercise" class="txt" data-session-add-exercise>'+
    '<option value="">Seleccionar ejercicio</option>'+Object.keys(S.profile.exercises).filter(function(id){return !S.profile.exercises[id].archived;}).map(function(id){var ex=S.profile.exercises[id];return '<option value="'+esc(id)+'">'+esc(ex.name)+'</option>';}).join('')+'</select></div><button class="btn ghost sm" data-act="session-add-exercise-cancel"'+(edit.saving?' disabled':'')+'>Cancelar</button>' : '<button class="btn ghost sm" data-act="session-add-exercise-picker"'+(edit.saving?' disabled':'')+'>Añadir ejercicio</button>';
  return '<section class="card"><p class="sec-title">Editar entrenamiento</p>' +
    '<div class="field"><label class="lab" for="session-routine-link">Rutina / programa</label><select class="txt" id="session-routine-link" data-session-routine-link'+(edit.saving?' disabled':'')+'>'+routineOptions+'</select><span class="hint">Solo se asociará si eliges una rutina. La app no asigna entrenos antiguos automáticamente.</span></div>' +
    '<div class="fields"><div class="field"><label class="lab" for="session-edit-date">Día del entrenamiento</label><input class="txt" id="session-edit-date" data-session-meta="date" type="date" required value="' + esc(date) + '"' + (edit.saving ? ' disabled' : '') + '></div>' +
    '<div class="field"><label class="lab" for="session-edit-hours">Horas</label><input class="txt" id="session-edit-hours" data-session-meta="hours" type="number" min="0" max="999" step="1" inputmode="numeric" required value="' + esc(editHours) + '"' + (edit.saving ? ' disabled' : '') + '></div>' +
    '<div class="field"><label class="lab" for="session-edit-minutes">Minutos</label><input class="txt" id="session-edit-minutes" data-session-meta="minutes" type="number" min="0" max="59" step="1" inputmode="numeric" required value="' + esc(editMinutes) + '"' + (edit.saving ? ' disabled' : '') + '></div></div>' +
    '<p class="small muted">La duración se guarda con precisión de minutos. Corrige aquí peso, reps o esfuerzo de cada serie; también puedes cambiar el tipo. Al editar una serie marcada, vuelve a quedar pendiente. La fecha corregida actualiza el resumen semanal.</p>' +
    setsHtml + addPicker +
    (edit.conflict ? '<div class="alert warn"><strong>Conflicto de sincronización</strong><p class="small muted">' + esc(edit.conflict.message) + '</p><div class="row"><button class="btn ghost sm" data-act="session-conflict-reload"' + (edit.saving ? ' disabled' : '') + '>Recargar versión remota</button><button class="btn sm" data-act="session-conflict-overwrite"' + (edit.saving ? ' disabled' : '') + '>Sobrescribir</button></div></div>' : '') +
    '<div class="row"><button class="btn sm" data-act="session-edit-save"' + (edit.saving ? ' disabled' : '') + '>Guardar cambios</button><button class="btn ghost sm" data-act="session-edit-cancel"' + (edit.saving ? ' disabled' : '') + '>Cancelar</button></div></section>';
}
function sessionEditSetValid(set){
  return !!set && validWeight(set.w) && Number.isInteger(set.r) && validReps(set.r);
}
function sessionEntryIsUnilateral(entry, exercise){
  return typeof entry.unilateral === 'boolean' ? entry.unilateral : !!(exercise && exercise.unilateral);
}
function sessionEditSetCanFinish(entry, set, exercise){
  if(!sessionEditSetValid(set)) return false;
  if(!sessionEntryIsUnilateral(entry,exercise) || set.pair === undefined) return true;
  var pair = entry.sets.filter(function(item){ return item.pair === set.pair; });
  return pair.length === 2 && pair.some(function(item){ return item.side === 'left'; }) &&
    pair.some(function(item){ return item.side === 'right'; }) && pair.every(sessionEditSetValid);
}
function prepareSessionForEdit(session){
  var editable = clone(session);
  editable.entries.forEach(function(entry){
    entry.sets.forEach(function(set){ set.editorDone=sessionEditSetValid(set); });
  });
  return editable;
}
function sessionEditProgressText(entry, exercise){
  var target=0, completed=0;
  if(sessionEntryIsUnilateral(entry,exercise)){
    var pairs = Object.create(null);
    entry.sets.forEach(function(set){
      if(set.pair === undefined || !isWorkSet(set)) return;
      var key = String(set.pair);
      if(!pairs[key]) pairs[key] = {left:false,right:false};
      if(set.side === 'left' || set.side === 'right') pairs[key][set.side] = !!set.editorDone;
    });
    target=Object.keys(pairs).filter(function(key){
      var sides=entry.sets.filter(function(set){return String(set.pair)===key&&isWorkSet(set);});
      return sides.some(function(set){return set.side==='left';})&&sides.some(function(set){return set.side==='right';});
    }).length;
    completed = Object.keys(pairs).filter(function(key){ return pairs[key].left && pairs[key].right; }).length;
  }else{
    target=entry.sets.filter(isWorkSet).length;
    completed=entry.sets.filter(function(set){return isWorkSet(set)&&set.editorDone;}).length;
  }
  return Math.min(target, completed) + '/' + target + ' series';
}
function refreshSessionEditProgress(entryIndex){
  var edit = S.sessionEdit, entry = edit && edit.session.entries[entryIndex];
  if(!entry) return;
  var progress = $('.session-entry-edit[data-entry="' + entryIndex + '"] .session-progress');
  if(progress) progress.textContent = sessionEditProgressText(entry, S.profile.exercises[entry.exId]);
}
function setSessionEditDone(entry, set, done, exercise){
  if(sessionEntryIsUnilateral(entry,exercise) && set.pair !== undefined){
    entry.sets.forEach(function(item){ if(item.pair === set.pair) item.editorDone = done; });
  }else set.editorDone = done;
}
function updateSessionEditFinishControl(entryIndex, setIndex){
  var edit = S.sessionEdit, entry = edit && edit.session.entries[entryIndex], set = entry && entry.sets[setIndex];
  var row = $('.session-set-edit[data-entry="' + entryIndex + '"][data-set="' + setIndex + '"]');
  var oldButton = row && $('.set-finish', row);
  if(!set || !oldButton) return;
  var exercise = S.profile.exercises[entry.exId], button = document.createElement('button');
  button.dataset.entry = String(entryIndex); button.dataset.set = String(setIndex); button.className = 'set-finish';
  if(set.editorDone){
    button.dataset.act = 'session-undo-finish-set';
    button.classList.add('set-finish-done');
    button.setAttribute('aria-label', 'Deshacer fin de la serie ' + (set.pair !== undefined ? set.pair + 1 : setIndex + 1));
    button.innerHTML = '<span aria-hidden="true">✓</span> Hecha';
  }else{
    button.dataset.act = 'session-finish-set';
    button.classList.add('btn','ghost','sm');
    button.textContent = 'Terminar serie';
    button.disabled = !sessionEditSetCanFinish(entry, set, exercise);
  }
  oldButton.replaceWith(button);
  refreshSessionEditProgress(entryIndex);
}
function updateSessionEditFinishControls(entryIndex, setIndex){
  var edit = S.sessionEdit, entry = edit && edit.session.entries[entryIndex], set = entry && entry.sets[setIndex];
  if(!set) return;
  var exercise = S.profile.exercises[entry.exId];
  if(sessionEntryIsUnilateral(entry,exercise) && set.pair !== undefined){
    entry.sets.forEach(function(item,index){ if(item.pair === set.pair) updateSessionEditFinishControl(entryIndex,index); });
  }else updateSessionEditFinishControl(entryIndex,setIndex);
  refreshSessionEditProgress(entryIndex);
}
function saveSessionEdit(){
  var edit = S.sessionEdit;
  if(!edit || edit.saving) return;
  var date = edit.date, hoursText = String(edit.hours), minutesText = String(edit.minutes);
  var hours = Number(hoursText), minutes = Number(minutesText);
  var validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && iso(parseISO(date)) === date;
  if(!validDate){ toast('Elige una fecha válida'); return; }
  if(hoursText.trim() === '' || minutesText.trim() === '' || !Number.isInteger(hours) || hours < 0 || hours > 999 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59){
    toast('Indica horas y minutos válidos'); return;
  }
  if(!edit.session.entries.length){ toast('El entrenamiento debe conservar al menos un ejercicio'); return; }
  var validSets = edit.session.entries.every(function(entry){
    if(!entry.sets || !entry.sets.length) return false;
    return entry.sets.every(function(set){
      return validWeight(set.w) && Number.isInteger(set.r) && validReps(set.r) &&
        (set.rir === null || set.rir === undefined || (Number.isFinite(set.rir) && set.rir >= 0 && set.rir <= 10));
    });
  });
  if(!validSets){ toast('Cada serie debe tener peso (0 para ejercicios con carga corporal), reps válidos y esfuerzo entre 0 y 10'); return; }
  var durationMs = (hours * 60 + minutes) * 60000;
  var updated = clone(edit.session);
  updated.entries.forEach(function(entry){
    entry.sets.forEach(function(set){ delete set.editorDone; });
  });
  Object.assign(updated, {date:date, durationMs:durationMs});
  var shiftToDate = function(timestamp){
    var original = new Date(timestamp), shifted = parseISO(date);
    shifted.setHours(original.getHours(), original.getMinutes(), original.getSeconds(), original.getMilliseconds());
    return shifted.getTime();
  };
  var legacyBase = Number.isFinite(edit.session.finishedAt)
    ? edit.session.finishedAt
    : (Number.isFinite(edit.session.ts) ? edit.session.ts : edit.session.startedAt);
  if(Number.isFinite(edit.session.startedAt) && !Number.isFinite(edit.session.finishedAt)){
    updated.startedAt = shiftToDate(edit.session.startedAt);
    updated.finishedAt = updated.startedAt + durationMs;
  } else if(Number.isFinite(edit.session.startedAt)){
    updated.startedAt = shiftToDate(edit.session.startedAt);
    updated.finishedAt = updated.startedAt + durationMs;
  } else if(Number.isFinite(legacyBase)){
    updated.finishedAt = shiftToDate(legacyBase);
    updated.startedAt = updated.finishedAt - durationMs;
  } else {
    var fallback = parseISO(date); fallback.setHours(12, 0, 0, 0);
    updated.finishedAt = fallback.getTime(); updated.startedAt = updated.finishedAt - durationMs;
  }
  updated.ts = updated.finishedAt;
  edit.saving = true; render();
  var editScope=storageScopeGeneration;
  Store.updateSession(updated, {overwrite:!!edit.overwrite}).then(function(saved){
    if(!isCurrentStorageScope(editScope)) return;
    saved=saved || updated;
    var index = S.sessions.findIndex(function(item){ return item.id === updated.id; });
    if(index >= 0) S.sessions[index] = saved;
    try {
      localStorage.setItem(LK, JSON.stringify({profile:S.profile,sessions:S.sessions}));
    } catch(error){
      toast('El entreno se actualizó en la cuenta, pero no se pudo guardar la copia local');
    }
    createAutoBackup();
    S.sessionEdit = null; render(); window.scrollTo(0,0); toast('Entrenamiento actualizado');
  }).catch(function(error){
    if(!isCurrentStorageScope(editScope)) return;
    if(S.sessionEdit && S.sessionEdit.id === updated.id){
      S.sessionEdit.saving=false;
      if(error && error.code==='session-conflict'){
        S.sessionEdit.conflict={message:error.message, remoteSession:error.remoteSession, deleted:!!error.deleted};
      }
    }
    render();
  });
}
function volumeText(volume){ return new Intl.NumberFormat('es-CL', {maximumFractionDigits:0}).format(Math.round(volumeInCurrentUnit(volume))); }
function weightSettingHelpHtml(key){
  var messages={
    inc:'Cuánto quieres aumentar al cumplir el objetivo. Por ejemplo, 2,5 kg.',
    loadStep:'El salto que permite tu equipo. La app ajusta la subida a múltiplos de este valor.',
    maxProgressIncrease:'Tope para aceptar una subida. Si lo supera, mantén el peso; 0 no pone límite.',
    warmupStep:'Redondea hacia abajo las aproximaciones automáticas. No cambia el peso de trabajo.'
  };
  return messages[key]?'<details class="weight-setting-help"><summary>¿Qué significa?</summary><p>'+messages[key]+'</p></details>':'';
}
function homeDashboard(){
  var start = new Date(), mondayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - mondayOffset); start.setHours(0, 0, 0, 0);
  var from = iso(start);
  var through=iso(new Date());
  var previousStart = new Date(start.getTime());
  previousStart.setDate(previousStart.getDate() - 7);
  var elapsedDays = Math.floor((Date.now() - start.getTime()) / 86400000) + 1;
  var previousThrough = new Date(previousStart.getTime());
  previousThrough.setDate(previousThrough.getDate() + elapsedDays - 1);
  previousThrough.setHours(23, 59, 59, 999);
  var week = S.sessions.filter(function(session){ return session.date >= from&&session.date<=through; });
  var previousWeek = S.sessions.filter(function(session){ return session.date >= iso(previousStart) && session.date <= iso(previousThrough); });
  var stats = week.reduce(function(total, session){
    var values = sessionStats(session);
    total.duration += Number(session.durationMs) || 0;
    if(Number(session.durationMs) > 0) total.hasDuration = true;
    total.volume += values.volume;
    total.effectiveSets += values.effectiveSets;
    return total;
  }, {duration:0, hasDuration:false, volume:0, effectiveSets:0});
  var previousStats = previousWeek.reduce(function(total, session){
    var values = sessionStats(session);
    total.volume += values.volume;
    total.effectiveSets += values.effectiveSets;
    return total;
  }, {volume:0, effectiveSets:0, sessions:previousWeek.length});
  previousStats.sessions = previousWeek.length;
  stats.sessions = week.length;
  var trend = weeklyProgressStatus(stats, previousStats);
  var sorted = S.sessions.slice().sort(function(a,b){ return a.date === b.date ? (b.ts || 0) - (a.ts || 0) : (a.date < b.date ? 1 : -1); });
  var avgVolumePerSession = week.length ? stats.volume / week.length : 0;
  var latest = sorted[0], suggestedRoutine=nextProgramRoutine(), activeRoutine=S.profile.activeRoutineId&&S.profile.routines[S.profile.activeRoutineId];
  var nextRoutine=suggestedRoutine&&suggestedRoutine.routine||activeRoutine;
  var primaryAction='start',primaryLabel=latest||routineList().length?'Nuevo entrenamiento':'Empezar primer entreno',primaryId='';
  if(suggestedRoutine){
    primaryAction='rut-start';primaryLabel='Empezar · '+suggestedRoutine.routine.name;primaryId=suggestedRoutine.routine.id;
  }else if(activeRoutine){
    primaryAction='rut-start';primaryLabel='Empezar · '+activeRoutine.name;primaryId=activeRoutine.id;
  }
  var focusTitle=nextRoutine?'Siguiente paso: '+nextRoutine.name:week.length?'Sigue con tu siguiente sesión habitual':'Registra tu siguiente entreno';
  var hasTrendBaseline=previousStats.sessions>0&&(previousStats.volume>0||previousStats.effectiveSets>0);
  var focusMessage=week.length
    ? hasTrendBaseline?'«'+trend.label+'» compara el volumen y las series con los mismos días de la semana pasada; no indica que debas subir o bajar el peso. Sigue el plan y usa la recomendación de cada ejercicio para ajustar la carga.':'Aún no hay una semana anterior comparable. Sigue el plan y usa la recomendación de cada ejercicio para elegir el peso; el resumen semanal no decide las cargas.'
    : nextRoutine?'Empieza con esta rutina y sigue la recomendación que aparece en cada ejercicio para elegir el peso y las repeticiones.':'Registra una serie y la app te dirá si hoy conviene subir peso o sumar reps.';
  var out = '<section class="home-dashboard"><div class="home-heading"><div><span class="home-eyebrow">Tu semana de entrenamiento</span><h2>Resumen semanal</h2></div>' +
    '<div class="home-heading-side"><span class="home-state-badge ' + esc(trend.status) + '">' + esc(trend.label) + '</span><span class="home-week">' + esc(dFmt(from, {day:'numeric', month:'short'})) + ' — hoy</span></div></div>' +
    '<p class="home-message">' + (week.length
      ? 'Ya sumaste ' + week.length + ' entreno' + (week.length===1?'':'s') + ' esta semana. Media por sesión: ' + volumeText(avgVolumePerSession) + ' ' + weightUnitLabel() + '·reps.'
      : 'Cada progreso empieza con una sesión. Hoy puedes dar ese primer paso.') + '</p>' +
    '<button class="btn home-start" data-act="'+primaryAction+'"'+(primaryId?' data-id="'+esc(primaryId)+'"':'')+' data-home-start><span aria-hidden="true">▶</span> '+esc(primaryLabel)+'</button>' +
    activeTrainingPlanHtml() +
    '<div class="home-focus-card">' +
      '<div class="home-focus-copy">' +
        '<span class="home-eyebrow">Qué te está diciendo la app</span>' +
        '<strong>' + esc(focusTitle) + '</strong>' +
        '<small>' + esc(focusMessage) + '</small>' +
      '</div>' +
      '<div class="home-focus-actions">' +
        '<span class="home-mini-chip ' + esc(trend.status) + '">' + esc(trend.label) + '</span>' +
        '<span class="home-mini-chip neutral">' + esc(trainingGoalLabel(S.profile.settings.trainingGoal)) + '</span>' +
      '</div>' +
    '</div>' +
    weeklyTrendSummaryHtml(stats, previousStats) +
    '<div class="weekly-stats"><div class="weekly-stat"><strong>' + week.length + '</strong><span>entrenamientos</span></div>' +
    '<div class="weekly-stat"><strong>' + (stats.hasDuration ? humanDuration(stats.duration) : '—') + '</strong><span>duración</span></div>' +
    '<div class="weekly-stat"><strong>' + stats.effectiveSets + '</strong><span>series efectivas</span></div>' +
    '<div class="weekly-stat"><strong>' + volumeText(stats.volume) + ' ' + weightUnitLabel() + '·reps</strong><span>carga × reps · sin aprox.</span></div></div>' +
    workoutReminderHtml(latest) +
    recoveryWeekSuggestionHtml() +
    weeklyMuscleSummaryHtml(week);
  if(latest){
    var latestStats = sessionStats(latest);
    var exercises = latest.entries.slice(0, 3).map(function(entry){
      var name = exName(entry.exId), initials = name.split(/\s+/).slice(0, 2).map(function(part){ return part.charAt(0); }).join('').toUpperCase();
      var effective = entryEffectiveSets(entry);
      var reps=entry.sets.reduce(function(total,set){return total+(setType(set)==='warmup'?0:Number(set.r)||0);},0);
      return '<div class="home-exercise"><span class="exercise-mark" aria-hidden="true">' + esc(initials) + '</span><span class="home-exercise-name">' + esc(name) + '</span><span class="home-exercise-meta">' + effective + ' series · ' + reps + ' reps</span></div>';
    }).join('');
    out += '<section class="latest-workout"><div class="latest-head"><div><span class="home-eyebrow">Tu actividad reciente</span><h3>' + esc(latest.routineName || (latest.demo ? 'Entreno de ejemplo' : 'Entrenamiento')) + '</h3><span class="latest-date">' + esc(dFmt(latest.date, {weekday:'long', day:'numeric', month:'long'})) + '</span></div>' +
      '<button class="text-button" data-act="tab" data-tab="historial">Ver historial</button></div>' +
      '<div class="latest-stats"><span><strong>' + (Number(latest.durationMs) > 0 ? humanDuration(latest.durationMs) : '—') + '</strong> duración</span><span><strong>' + volumeText(latestStats.volume) + ' ' + weightUnitLabel() + '·reps</strong> carga × reps · sin aprox.</span><span><strong>' + latestStats.effectiveSets + '</strong> series efectivas</span></div>' +
      (exercises ? '<div class="home-exercises">' + exercises + (latest.entries.length > 3 ? '<span class="more-exercises">+' + (latest.entries.length - 3) + ' más</span>' : '') + '</div>' : '') +
      recentSessionDetailsHtml(latest) +
      '</section>';
  } else {
    out += '<section class="latest-workout empty-latest"><span class="home-eyebrow">Tu actividad reciente</span><h3>Tu primer entreno empieza aquí</h3><p>Cuando registres una sesión, aquí verás su duración, volumen y ejercicios.</p></section>';
  }
  out += '</section>';
  if(!latest && !routineList().length) out += '<section class="card home-first"><div class="home-first-intro"><span class="home-first-icon" aria-hidden="true">✦</span><div><p class="sec-title">Tu entrenamiento, a tu manera</p><p>Empieza con un ejemplo o prepara tu propia rutina. La app te ayudará a registrar cada sesión y a decidir qué buscar la próxima vez.</p></div></div><div class="home-first-steps"><div><strong>1</strong><span>Elige una rutina o empieza con ejercicios sugeridos.</span></div><div><strong>2</strong><span>Anota peso, repeticiones y esfuerzo en cada serie.</span></div></div><div class="row"><button class="btn sm" data-act="library-open-section" data-section="rutinas">Crear rutina</button><button class="btn ghost sm" data-act="demo-load">Probar con ejemplo</button></div></section>';
  if(!latest) out += routineQuick() + suggestHtml();
  if(S.picker) out += pickerHtml('day');
  return out;
}
var DELOAD_DISMISSED_KEY='sobrecarga:deload-dismissed:v1';
function recoveryWeekSuggestionHtml(){
  var cutoff=new Date(); cutoff.setDate(cutoff.getDate()-21);
  var cutoffDate=iso(cutoff);
  var recentSessions=S.sessions.filter(function(session){return !session.demo&&session.date>=cutoffDate;})
    .sort(function(a,b){return a.date===b.date?(Number(b.ts)||0)-(Number(a.ts)||0):b.date.localeCompare(a.date);});
  var sessionsByExercise=Object.create(null);
  recentSessions.forEach(function(session){
    var exerciseIds=new Set(session.entries.map(function(entry){return entry.exId;}));
    exerciseIds.forEach(function(id){
      var history=sessionsByExercise[id]||(sessionsByExercise[id]=[]);
      if(history.length<2) history.push(session);
    });
  });
  var declining=[];
  Object.keys(S.profile.exercises).forEach(function(id){
    var ex=exById(id);
    if(!ex||ex.archived) return;
    var history=sessionsByExercise[id]||[];
    if(history.length<2) return;
    var currentEntry=history[0].entries.filter(function(entry){return entry.exId===id;});
    var previousEntry=history[1].entries.filter(function(entry){return entry.exId===id;});
    var currentSets=currentEntry.reduce(function(all,entry){return all.concat(entry.sets||[]);},[]);
    var previousSets=previousEntry.reduce(function(all,entry){return all.concat(entry.sets||[]);},[]);
    var currentPlan=analyze(ex,effectiveSetsFor(ex,currentSets,history[0].date),effectiveSetsFor(ex,previousSets,history[1].date),S.profile.settings);
    if(currentPlan&&currentPlan.status==='bajar') declining.push({id:id,name:ex.name,status:'bajar'});
  });
  var suggestion=Engine.suggestDeload(declining);
  if(!suggestion) return '';
  var today=iso(new Date());
  try { if(localStorage.getItem(DELOAD_DISMISSED_KEY)===today) return ''; }
  catch(error){ console.warn('No se pudo leer el estado de la sugerencia de descarga',error); }
  var names=declining.slice(0,3).map(function(item){return esc(item.name);}).join(', ');
  return '<aside class="recovery-week-suggestion" aria-live="polite"><div><span class="home-eyebrow">Señal de recuperación</span><strong>Podrías considerar una semana más liviana</strong><p>En '+suggestion.count+' ejercicios el rendimiento quedó bajo el mínimo durante dos entrenos seguidos'+(names?' (por ejemplo: '+names+(suggestion.count>3?' y otros':'')+').':'.')+' Si te sirve, reduce algo el peso o las series por una semana y vuelve gradualmente. Es una sugerencia editable: no cambia tus rutinas ni tus datos.</p></div><button class="btn ghost sm" data-act="deload-dismiss">Entendido</button></aside>';
}
var REMINDER_DISMISSED_KEY='sobrecarga:reminder-dismissed:v1';
function workoutReminderHtml(latest){
  var settings=S.profile.settings;
  if(!settings.reminderEnabled || !latest || !validDate(latest.date)) return '';
  var today=iso(new Date()), todayUtc=Date.parse(today+'T00:00:00Z');
  var latestUtc=Date.parse(latest.date+'T00:00:00Z');
  var elapsed=Math.floor((todayUtc-latestUtc)/86400000);
  if(!Number.isFinite(elapsed) || elapsed<Number(settings.reminderIntervalDays)) return '';
  try {
    if(localStorage.getItem(REMINDER_DISMISSED_KEY)===latest.id+':'+today) return '';
  } catch(error){ console.warn('No se pudo leer el estado del recordatorio',error); }
  return '<aside class="workout-reminder" aria-live="polite"><div><strong>¿Te gustaría entrenar hoy?</strong><p>Han pasado '+elapsed+' días desde tu último entreno. Es solo un recordatorio; tú decides si hoy te conviene entrenar.</p></div><div class="row"><button class="btn sm" data-act="start">Empezar un entreno</button><button class="btn ghost sm" data-act="reminder-dismiss" data-session="'+esc(latest.id)+'">Ahora no</button></div></aside>';
}
function viewHoy(){
  var out = savedHtml();
  if(!S.draft.entries.length) return out + homeDashboard();
  var done = workingDone();
  var rt = S.draft.routineId && S.profile.routines[S.draft.routineId];
  out += '<div class="workout-screen"><div class="head-row workout-heading"><div><span class="workout-eyebrow">Sesión en curso</span><h2>' + esc(rt?rt.name:'Entrenamiento') + '</h2></div><div class="workout-heading-actions"><button class="btn ghost sm" data-act="focus-next-set">Siguiente serie</button><button class="btn ghost sm" data-act="screen-awake-toggle" aria-pressed="' + S.screenAwake + '">' + (S.screenAwake?'Pantalla activa ✓':'Mantener pantalla activa') + '</button><button class="btn ghost sm" data-act="workout-simple-toggle" aria-pressed="' + S.simpleWorkoutMode + '">' + (S.simpleWorkoutMode?'Vista completa':'Modo simple') + '</button></div></div>';
  out += workoutOverviewHtml();
  out += '<p class="draft-save-status" id="draft-save-status" data-state="' + esc(S.draftSaveState) + '">' +
    (S.draftSaveState==='synced'?'Guardado y sincronizado':S.draftSaveState==='localOnly'?'Guardado local · sincronización pendiente':S.draftSaveState==='saving'?'Guardando…':S.draftSaveState==='error'?'No se pudo guardar':'Guardado en este dispositivo') + '</p>';
  if(S.draft.entries.length) out += restTimerHtml();
  if(rt) out += '<p class="workout-routine-label">Rutina activa <strong>' + esc(rt.name) + '</strong></p>';
  if(!S.draft.entries.length && !S.picker) out += routineQuick();
  out += S.draft.entries.map(entryHtml).join('');
  if(S.picker) out += pickerHtml('day');
  else out += '<button class="btn ' + (S.draft.entries.length ? 'ghost' : '') + ' block" data-act="start">+ Añadir ejercicio</button>';
  if(!S.draft.entries.length && !S.picker) out += suggestHtml();
  if(S.draft.entries.length){
    if(typeof S.confirm==='string' && S.confirm.indexOf('start:')===0){
      var replaceRoutineId=S.confirm.slice('start:'.length);
      var replaceRoutine=S.profile.routines[replaceRoutineId];
      out += '<section class="card workout-replace-confirm"><p class="sec-title">Hay un entreno en curso</p><p class="small">Si empiezas '+esc(replaceRoutine?replaceRoutine.name:'otra rutina')+', se reemplazarán los datos aún no guardados del entreno actual. Termina el entreno o descarta el borrador si no quieres conservarlo.</p>'+
        '<div class="row"><button class="btn danger" data-act="start-routine-confirm" data-id="'+esc(replaceRoutineId)+'">Reemplazar entreno</button><button class="btn ghost" data-act="start-routine-cancel">Cancelar</button></div></section>';
    } else if(S.confirm === 'finish-routine'){
      out += '<section class="card"><p class="sec-title">¿Actualizar la rutina?</p><p class="small">Cambiaste el orden o la configuración de este entreno. Puedes guardar esos cambios para la próxima vez o dejar la rutina como estaba antes de entrenar.</p>' +
        routineUpdatePreviewHtml()+
        '<div class="row"><button class="btn" data-act="finish-update"' + (done && !S.finishSaving ? '' : ' disabled') + '>Actualizar rutina y terminar</button><button class="btn ghost" data-act="finish-keep"' + (done && !S.finishSaving ? '' : ' disabled') + '>Terminar sin cambiarla</button><button class="btn ghost" data-act="finish-cancel">Volver al entreno</button></div></section>';
    } else {
      out += '<div class="workout-finish"><div class="row"><button class="btn" id="finish" data-act="finish"' + (done && !S.finishSaving ? '' : ' disabled') + '>' + (S.finishSaving ? 'Guardando…' : 'Terminar entreno') + '</button>' +
        (S.confirm === 'discard'
          ? '<button class="btn danger" data-act="discard-ok">Confirmar descarte</button>'
          : '<button class="btn ghost" data-act="discard">Descartar</button>') + '</div></div>';
    }
  }
  return out + '</div>' + workoutCalculatorSheetHtml();
}

/* ---------- rutinas ---------- */
function effInputVal(rir){ return fmt(S.profile.settings.mode === 'rpe' ? 10 - rir : rir); }
function newItem(exId){
  var ex = exById(exId), ef = [];
  for(var i=0;i<ex.sets;i++) ef.push(S.profile.settings.targetRir);
  var item=Object.assign({exId:exId, sets:ex.sets, warmupSets:Number(ex.warmupSets) || 0, specialSets:specialSetTypes(ex), min:ex.min, max:ex.max, inc:ex.inc, loadStep:exerciseLoadStep(ex), maxProgressIncrease:Number(ex.maxProgressIncrease)||0, progressionMode:ex.progressionMode==='weight'?'weight':'double', efforts:ef, unilateral:!!ex.unilateral, setPlan:setPlanFor(ex)}, warmupSettings(ex));
  syncSetPlanConfig(item);
  return item;
}
function viewRut(){
  if(S.pedit) return programEditor();
  if(S.redit) return routineEditor();
  if(S.selectedRoutine && S.profile.routines[S.selectedRoutine]) return routineLibraryDetail(S.profile.routines[S.selectedRoutine]);
  return Library.render(S,{
    routineList:routineList,
    routineSummary:routineSummary,
    routineMuscleLabel:routineMuscleLabel,
    esc:esc,
    dFmt:dFmt,
    engine:Engine,
    viewExercises:viewEj
  });
}
function routineSummary(routine){
  var workingSets=0,warmupSets=0,muscles=[];
  routine.items.forEach(function(item){
    setPlanFor(item).forEach(function(slot){
      if(slot.type==='warmup') warmupSets++;
      else workingSets+=slot.type==='dropset'?slot.stages:1;
    });
    muscleAssignments(exById(item.exId)||item).forEach(function(assignment){
      var group=muscleGroupId(assignment.id);
      if(group&&group!=='unassigned'&&MUSCLE_GROUPS[group]&&muscles.indexOf(group)<0) muscles.push(group);
    });
  });
  var sessions=S.sessions.filter(function(session){return session.routineId===routine.id;})
    .sort(function(a,b){return a.date===b.date?(Number(b.ts)||0)-(Number(a.ts)||0):b.date.localeCompare(a.date);});
  return {workingSets:workingSets,warmupSets:warmupSets,muscles:muscles,lastSession:sessions[0]||null};
}
function routineMuscleLabel(summary){
  if(!summary.muscles.length) return 'Músculos sin asignar';
  return summary.muscles.slice(0,3).map(function(group){return MUSCLE_GROUPS[group];}).join(', ')+
    (summary.muscles.length>3?' + '+(summary.muscles.length-3):'');
}
function routineItemPlanSummary(item){
  var counts={};
  setPlanFor(item).forEach(function(slot){
    counts[slot.type]=(counts[slot.type]||0)+(slot.type==='dropset'?slot.stages:1);
  });
  return Object.keys(counts).map(function(type){
    var count=counts[type],label=SET_TYPES[type]||type;
    return count+' '+label+(count===1?'':'s');
  }).join(' · ');
}
function routineExerciseHistory(exId){
  var history=entriesFor(exId);
  if(!history.length) return 'Sin registro previo';
  var latest=history[history.length-1], ex=exById(exId);
  var effective=entryEffectiveSets({sets:effectiveSetsFor(ex||{},latest.sets,latest.date),unilateral:!!(ex&&ex.unilateral)});
  return 'Último registro: '+dFmt(latest.date)+' · '+effective+' series efectivas';
}
function programEditor(){
  return RoutineViews.programEditor(S,{esc:esc});
}
function routineLibraryDetail(routine){
  return RoutineViews.routineDetail(S,routine,{
    routineSummary:routineSummary,
    routineMuscleLabel:routineMuscleLabel,
    routineExerciseHistory:routineExerciseHistory,
    routineItemPlanSummary:routineItemPlanSummary,
    exById:exById,
    exName:exName,
    setTypeLabel:function(type){return SET_TYPES[type]||type;},
    esc:esc,
    dFmt:dFmt
  });
}
function routineItemsForEdit(routine){
  return clone(routine.items).map(function(item){
    if(!Array.isArray(item.specialSets)) item.specialSets=specialSetTypes(exById(item.exId));
    else item.specialSets=specialSetTypes(item);
    item.loadStep = Number(item.loadStep) > 0 ? Number(item.loadStep) : exerciseLoadStep(exById(item.exId) || item);
    item.efforts = (item.efforts || []).slice();
    while(item.efforts.length < item.sets) item.efforts.push(item.efforts.length ? item.efforts[item.efforts.length-1] : S.profile.settings.targetRir);
    item.efforts = item.efforts.slice(0, item.sets);
    Object.assign(item, warmupSettings(item));
    item.setPlan=setPlanFor(item);
    syncSetPlanConfig(item);
    return item;
  });
}
function duplicateRoutine(id){
  var routine = S.profile.routines[id];
  if(!routine) return;
  S.redit = {id:null, name:routine.name + ' (copia)', items:routineItemsForEdit(routine), pick:false, programId:routine.programId || ''};
  S.selectedRoutine = null; S.tab = 'rutinas'; S.librarySection = 'rutinas'; S.confirm = null; render(); window.scrollTo(0, 0);
}
function routineEditor(){
  return RoutineViews.routineEditor(S,{
    esc:esc,
    warmupSettings:warmupSettings,
    setPlanEditorHtml:function(item,index){return setPlanEditorHtml(item,'routine',index);},
    routineItemPlanSummary:routineItemPlanSummary,
    weightInput:weightInput,
    effInputVal:effInputVal,
    weightSettingHelpHtml:weightSettingHelpHtml,
    exName:exName,
    weightUnitLabel:weightUnitLabel,
    exerciseLoadStep:exerciseLoadStep,
    exById:exById,
    setTypeLabel:function(type){return SET_TYPES[type]||type;},
    weightText:weightText,
    pickerHtml:pickerHtml
  });
}

function niceStep(raw){
  if(!(raw > 0) || !Number.isFinite(raw)) return 1;
  var base=Math.pow(10,Math.floor(Math.log10(raw))), multipliers=[1,2,2.5,5,10];
  for(var i=0;i<multipliers.length;i++){
    var step=multipliers[i]*base;
    if(Number.isFinite(step) && step>=raw) return step;
  }
  return raw;
}
function chartSvg(pts, unit){
  unit = unit || 'kg';
  pts = (pts || []).filter(function(point){ return point && Number.isFinite(point.y); });
  if(pts.length < 2) return '<p class="muted small">Con dos entrenos aparece la curva de progreso.</p>';
  var W = Math.max(280, Math.min(600, document.documentElement.clientWidth - 64)), H = 190, L = 42, R = 16, T = 18, B = 26;
  var ys = pts.map(function(p){ return p.y; });
  var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
  var span = Math.max(hi - lo, 4); lo -= span*0.2; hi += span*0.2;
  var step = niceStep((hi - lo) / 4), t = Math.ceil(lo/step)*step, ticks = [];
  for(; t <= hi && ticks.length < 12; t += step) ticks.push(Math.round(t*100)/100);
  var X = function(i){ return L + i*(W-L-R)/(pts.length-1); };
  var Y = function(v){ return T + (hi - v)/(hi - lo)*(H - T - B); };
  var g = '', i;
  ticks.forEach(function(v){
    g += '<line x1="' + L + '" x2="' + (W-R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="var(--line)" stroke-width="1"/>' +
      '<text class="ct" x="' + (L-6) + '" y="' + (Y(v)+4).toFixed(1) + '" text-anchor="end">' + fmt(v) + '</text>';
  });
  var cnt = Math.min(pts.length, 4), idx = [];
  for(i=0;i<cnt;i++){ var k = Math.round(i*(pts.length-1)/(cnt-1)); if(idx.indexOf(k) === -1) idx.push(k); }
  idx.forEach(function(k){
    g += '<text class="ct" x="' + X(k).toFixed(1) + '" y="' + (H-8) + '" text-anchor="' + (k === 0 ? 'start' : (k === pts.length-1 ? 'end' : 'middle')) + '">' + esc(pts[k].label) + '</text>';
  });
  var d = pts.map(function(p, k){ return (k ? 'L' : 'M') + X(k).toFixed(1) + ' ' + Y(p.y).toFixed(1); }).join(' ');
  g += '<path d="' + d + '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>';
  pts.forEach(function(p, k){
    var lastPt = k === pts.length-1;
    g += '<circle cx="' + X(k).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="' + (lastPt ? 5 : 3.5) + '" fill="' + (lastPt ? 'var(--accent)' : 'var(--surface)') + '" stroke="var(--accent)" stroke-width="2"/>';
  });
  var lp = pts[pts.length-1];
  g += '<text class="cv" x="' + X(pts.length-1).toFixed(1) + '" y="' + (Y(lp.y) - 10).toFixed(1) + '" text-anchor="end">' + fmt1(lp.y) + ' ' + unit + '</text>';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:' + W + 'px" role="img" aria-label="Evolución del ejercicio por entreno">' + g + '</svg>';
}
function loadTools(){
  return loadToolProfiles().filter(function(tool){
    return typeof tool.baseWeight==='number'&&Number.isFinite(tool.baseWeight)&&tool.plates.length>0;
  });
}
function plateProfiles(){
  var profiles=S.profile.settings.plateProfiles, ids={};
  if(!Array.isArray(profiles)) return [];
  return profiles.filter(function(profile){
    if(!profile||typeof profile.id!=='string'||!profile.id||ids[profile.id]||
      typeof profile.name!=='string'||!profile.name.trim()||profile.name.length>50||
      !Array.isArray(profile.plates)||profile.plates.length>30||
      !profile.plates.every(function(weight){return Number.isFinite(Number(weight))&&Number(weight)>0&&Number(weight)<=100;})) return false;
    ids[profile.id]=true;
    return true;
  });
}
function loadToolProfiles(){
  var tools=S.profile.settings.loadingTools, profiles=plateProfiles();
  return Array.isArray(tools)?tools.filter(function(tool){
    return tool&&typeof tool.id==='string'&&typeof tool.name==='string'&&tool.name.trim()&&
      ['bar','independent'].includes(tool.type)&&(tool.baseWeight===null||(typeof tool.baseWeight==='number'&&Number.isFinite(tool.baseWeight)&&tool.baseWeight>=0&&tool.baseWeight<=1000));
  }).map(function(tool){
    var linked=profiles.filter(function(profile){return profile.id===tool.plateProfileId;})[0];
    return Object.assign({},tool,{category:typeof tool.category==='string'&&tool.category.trim().length<=40?tool.category.trim():'',plates:linked?linked.plates:tool.plates});
  }).filter(function(tool){
    return Array.isArray(tool.plates)&&tool.plates.length<=30&&
      tool.plates.every(function(weight){return Number.isFinite(Number(weight))&&Number(weight)>0&&Number(weight)<=100;});
  }):[];
}
function parsePlateWeights(value){
  var raw=String(value).trim()?String(value).split(';'):[];
  var parsed=raw.map(function(weight){return toKg(weight.trim());});
  return parsed.length>30||parsed.some(function(weight){return weight===null||weight<=0||weight>100;})?null:parsed;
}
function loadToolStatusMessage(tool){
  var missing=[];
  if(typeof tool.baseWeight!=='number'||!Number.isFinite(tool.baseWeight)) missing.push('el peso base');
  if(!tool.plates.length) missing.push('al menos un disco disponible por lado o brazo');
  return missing.length?'Para habilitar el cálculo, indica '+missing.join(' y ')+'. No se asumirá un peso estándar.':'';
}
function plateProfileSettingsHtml(){
  var profiles=plateProfiles();
  return '<section class="card"><p class="sec-title">Perfiles de discos reutilizables</p><p class="small muted">Configura una lista de discos una sola vez y asígnala a varias barras o máquinas. La lista representa los discos disponibles por cada lado o brazo; no es un recuento de existencias.</p>'+
    (profiles.length?'<div class="plate-profile-list">'+profiles.map(function(profile){
      var isConfirm=S.confirm==='plate-profile:'+profile.id;
      var linkedCount=(S.profile.settings.loadingTools||[]).filter(function(tool){return tool&&tool.plateProfileId===profile.id;}).length;
      return '<article class="plate-profile-card"><label class="field"><span class="lab">Nombre del perfil</span><input class="txt" data-plate-profile="name" data-id="'+esc(profile.id)+'" value="'+esc(profile.name)+'" maxlength="50"></label>'+
        '<label class="field"><span class="lab">Discos por lado o brazo ('+weightUnitLabel()+' por disco)</span><input class="txt" data-plate-profile="plates" data-id="'+esc(profile.id)+'" value="'+esc(profile.plates.map(weightInput).join('; '))+'" placeholder="20; 10; 5; 2,5"></label>'+
        '<p class="small muted">'+linkedCount+' equipo'+(linkedCount===1?' vinculado':'s vinculados')+'</p>'+
        '<div class="row">'+(isConfirm?'<button class="btn danger sm" data-act="plate-profile-remove-ok" data-id="'+esc(profile.id)+'">Eliminar perfil y conservar discos en equipos</button><button class="btn ghost sm" data-act="plate-profile-remove-cancel">Cancelar</button>':'<button class="btn ghost sm" data-act="plate-profile-remove" data-id="'+esc(profile.id)+'">Eliminar perfil</button>')+'</div></article>';
    }).join(''):'<p class="small muted">Aún no tienes perfiles compartidos. Puedes crear uno aquí o convertir los discos de un equipo existente.</p>')+
    '<button class="btn ghost sm" data-act="plate-profile-add"'+(profiles.length>=20?' disabled':'')+'>Crear perfil de discos</button></section>';
}
function loadToolSettingsHtml(){
  var tools=loadToolProfiles();
  var profiles=plateProfiles();
  var categories=['Barra','Prensa','Polea','Máquina','Máquina de hip thrust'];
  tools.forEach(function(tool){if(tool.category&&!categories.some(function(category){return category.toLocaleLowerCase()===tool.category.toLocaleLowerCase();})) categories.push(tool.category);});
  var categoryOptions=categories.map(function(category){return '<option value="'+esc(category)+'"></option>';}).join('');
  return plateProfileSettingsHtml()+'<section class="card" id="load-tool-settings"><p class="sec-title">Barras y máquinas cargables</p><p class="small muted">Configura cada barra o estación con su peso base. Puedes usar una lista de discos propia o vincularla a un perfil reutilizable. Los pesos se guardan en kg y se muestran en la unidad elegida.</p><datalist id="load-tool-categories">'+categoryOptions+'</datalist>' +
    (tools.length?'<div class="load-tool-list">'+tools.map(function(tool,index){
      var isConfirm=S.confirm==='load-tool:'+tool.id;
      var profileOptions='<option value="">Discos propios de este equipo</option>'+profiles.map(function(profile){return '<option value="'+esc(profile.id)+'"'+(profile.id===tool.plateProfileId?' selected':'')+'>'+esc(profile.name)+'</option>';}).join('');
      var currentProfile=profiles.filter(function(profile){return profile.id===tool.plateProfileId;})[0];
      return '<article class="load-tool-card"><h3>'+esc(tool.name||('Equipo '+(index+1)))+'</h3>'+
        '<label class="field"><span class="lab">Nombre</span><input class="txt" data-load-tool="name" data-id="'+esc(tool.id)+'" value="'+esc(tool.name)+'" maxlength="50"></label>'+
        '<label class="field"><span class="lab">Categoría (opcional)</span><input class="txt" data-load-tool="category" data-id="'+esc(tool.id)+'" list="load-tool-categories" value="'+esc(tool.category)+'" maxlength="40" placeholder="Prensa, polea, máquina de hip thrust…"></label>'+
        '<div class="fields"><label class="field"><span class="lab">Mecánica de carga</span><select class="txt" data-load-tool="type" data-id="'+esc(tool.id)+'"><option value="bar"'+(tool.type==='bar'?' selected':'')+'>Barra: discos por lado</option><option value="independent"'+(tool.type==='independent'?' selected':'')+'>Brazos independientes: discos por brazo</option></select></label>'+
        '<label class="field"><span class="lab">'+(tool.type==='bar'?'Peso total de la barra sin discos':'Resistencia base por brazo')+' ('+weightUnitLabel()+')</span><input class="txt" data-load-tool="baseWeight" data-id="'+esc(tool.id)+'" inputmode="decimal" value="'+esc(weightInput(tool.baseWeight))+'"></label></div>'+
        '<label class="field"><span class="lab">Lista de discos para este equipo</span><select class="txt" data-load-tool="plateProfile" data-id="'+esc(tool.id)+'">'+profileOptions+'</select></label>'+
        (currentProfile?'<p class="small muted">Usa el perfil «'+esc(currentProfile.name)+'»: '+esc(currentProfile.plates.map(weightText).join('; '))+' por lado o brazo.</p>':
          '<label class="field"><span class="lab">Discos disponibles por lado'+(tool.type==='independent'?' / brazo':'')+' ('+weightUnitLabel()+' por disco)</span><input class="txt" data-load-tool="plates" data-id="'+esc(tool.id)+'" value="'+esc(tool.plates.map(weightInput).join('; '))+'" placeholder="20; 10; 5; 2,5"></label>')+
        '<p class="small muted">'+(tool.type==='bar'?'El peso objetivo incluye la barra.':'El objetivo se interpreta por brazo; la calculadora también mostrará el total de los dos brazos.')+'</p>'+
        '<p class="small warn-text" data-load-tool-status="'+esc(tool.id)+'"'+(loadToolStatusMessage(tool)?'':' hidden')+'>'+esc(loadToolStatusMessage(tool))+'</p>'+
        '<div class="row">'+(isConfirm?'<button class="btn danger sm" data-act="load-tool-remove-ok" data-id="'+esc(tool.id)+'">Confirmar eliminar</button><button class="btn ghost sm" data-act="load-tool-remove-cancel">Cancelar</button>':'')+
        (!isConfirm&&!currentProfile&&tool.plates.length&&profiles.length<20?'<button class="btn ghost sm" data-act="load-tool-share" data-id="'+esc(tool.id)+'">Guardar discos como perfil reutilizable</button>':'')+
        (!isConfirm?'<button class="btn ghost sm" data-act="load-tool-copy" data-id="'+esc(tool.id)+'">Duplicar configuración</button><button class="btn ghost sm" data-act="load-tool-remove" data-id="'+esc(tool.id)+'">Eliminar equipo</button>':'')+'</div></article>';
    }).join(''):'<p class="small muted">Todavía no has configurado una barra o máquina cargable.</p>')+
    '<button class="btn ghost sm" data-act="load-tool-add"'+(tools.length>=10?' disabled':'')+'>Añadir equipo cargable</button></section>';
}
function plateStackHtml(plates,sideLabel){
  var sorted=plates.slice().sort(function(a,b){return a-b;});
  var disks=sorted.map(function(weight){
    var width=Math.max(15,Math.min(30,11+Math.sqrt(weight)*3));
    return '<span class="plate-disk" style="--plate-width:'+width.toFixed(1)+'px" title="'+esc(weightText(weight))+'">'+esc(fmt(fromKg(weight)))+'</span>';
  }).join('');
  return '<div class="plate-side"><span class="plate-side-label">'+sideLabel+'</span><div class="plate-stack">'+disks+'</div></div>';
}
function loadingCalculatorHtml(ex){
  var tools=loadTools();
  if(!tools.length){
    var configuredTools=loadToolProfiles();
    var incompleteTools=configuredTools.filter(function(tool){
      return typeof tool.baseWeight!=='number'||!Number.isFinite(tool.baseWeight)||!tool.plates.length;
    });
    var incompleteMessage=configuredTools.length
      ? 'Configuración pendiente: '+incompleteTools.map(function(tool){
          var missing=[];
          if(typeof tool.baseWeight!=='number'||!Number.isFinite(tool.baseWeight)) missing.push('peso base');
          if(!tool.plates.length) missing.push('al menos un disco por lado o brazo');
          return '«'+esc(tool.name)+'» ('+missing.join(' y ')+')';
        }).join('; ')+'. Completa estos datos para habilitar el cálculo.'
      : 'Configura el peso base y al menos un disco disponible por lado o brazo. La app no supondrá pesos de fábrica.';
    return '<section class="load-calculator"><h3 id="loading-calculator-title">Calculadora de discos</h3><p class="small muted">'+incompleteMessage+'</p><button class="btn ghost sm" data-act="configure-load-tools">'+(configuredTools.length?'Revisar equipo':'Configurar equipo')+'</button></section>';
  }
  var selected=tools.filter(function(tool){return tool.id===ex.loadToolId;})[0]||tools[0];
  var current=S.loadingCalc&&S.loadingCalc.exId===ex.id&&S.loadingCalc.toolId===selected.id?S.loadingCalc:null;
  var options=tools.map(function(tool){return '<option value="'+esc(tool.id)+'"'+(tool.id===selected.id?' selected':'')+'>'+esc(tool.category?tool.category+' · '+tool.name:tool.name)+'</option>';}).join('');
  var inputId='loading-target-'+esc(ex.id), activeCalc=S.loadingCalc&&S.loadingCalc.exId===ex.id?S.loadingCalc:null;
  var workoutEntry=activeCalc&&activeCalc.open&&Number.isInteger(activeCalc.entryIndex)?S.draft.entries[activeCalc.entryIndex]:null;
  var rowIndex=workoutEntry?(Number.isInteger(activeCalc.rowIndex)?activeCalc.rowIndex:calculatorRowIndexForEntry(workoutEntry)):null;
  var rowOptions=workoutEntry?workoutEntry.rows.map(function(row,index){
    if(!countsForProgress(row)) return '';
    return '<option value="'+index+'"'+(index===rowIndex?' selected':'')+'>Serie '+(index+1)+(row.restTriggered?' · completada':'')+'</option>';
  }).join(''):'';
  var canApply=!!(workoutEntry&&rowOptions);
  var targetValue=current&&Number.isFinite(current.targetKg)?fmt(fromKg(current.targetKg)):(activeCalc&&Number.isFinite(activeCalc.targetKg)?fmt(fromKg(activeCalc.targetKg)):'');
  var quickPlates=Array.from(new Set(selected.plates.map(function(weight){return Math.round(Number(weight)*1000)/1000;}))).sort(function(a,b){return b-a;});
  var quickChoices=quickPlates.length?'<div class="plate-quick"><span class="lab">Atajos: añadir disco '+(selected.type==='bar'?'por lado':'por brazo')+'</span><div class="plate-quick-list">'+quickPlates.map(function(weight){
    var increase=selected.type==='bar'?weight*2:weight;
    return '<button class="plate-quick-chip" data-act="loading-target-step" data-weight="'+weight+'" type="button">+'+weightText(increase)+'</button>';
  }).join('')+'</div></div>':'';
  var pendingApply=activeCalc&&activeCalc.pendingApply;
  var pendingTool=activeCalc&&loadToolProfiles().filter(function(tool){return tool.id===activeCalc.toolId;})[0];
  var pendingRow=workoutEntry&&pendingApply&&workoutEntry.rows[pendingApply.rowIndex];
  var pendingUnilateral=workoutEntry?!!effEx(workoutEntry).unilateral:!!ex.unilateral;
  var pendingHasWeight=pendingRow&&(pendingUnilateral
    ? [ensureRowMode(pendingRow,true).right.w,ensureRowMode(pendingRow,true).left.w].some(function(value){return String(value===null||value===undefined?'':value).trim()!=='';})
    : String(pendingRow.w===null||pendingRow.w===undefined?'':pendingRow.w).trim()!=='');
  var pendingWeightLabel=pendingApply?weightText(pendingApply.weightKg)+(pendingTool&&pendingTool.type==='independent'?' por brazo':''):'';
  var result='';
  if(current&&current.result){
    var optionHtml=function(label,option,choice){
      if(!option) return '';
      var plates=option.plates.length?option.plates.map(function(weight){return weightText(weight);}).join(' + '):'sin discos adicionales';
      var targetWeight=selected.type==='bar'?option.totalKg:option.perArmKg;
      var appliedLabel=selected.type==='bar'?weightText(option.totalKg):weightText(option.perArmKg)+' por brazo';
      return '<article class="load-result-option"><div class="load-result-copy"><strong>'+label+'</strong>'+(selected.type==='bar'
        ? '<span>Total: '+weightText(option.totalKg)+' · barra: '+weightText(selected.baseWeight)+' · discos por lado: '+plates+'</span>'
        : '<span>Por brazo: '+weightText(option.perArmKg)+' · discos en cada brazo: '+plates+' · ambos brazos: '+weightText(option.totalKg)+' total</span>')+
        '<div class="plate-visual" role="img" aria-label="'+esc((selected.type==='bar'?'Barra: discos por lado ':'Máquina: discos por brazo ')+plates)+'">'+
        plateStackHtml(option.plates,selected.type==='bar'?'Lado izquierdo':'Brazo izquierdo')+
        '<span class="plate-visual-center">'+(selected.type==='bar'?'Barra':'Equipo')+'<strong>'+weightText(selected.baseWeight)+(selected.type==='bar'?' total':' por brazo')+'</strong></span>'+
        plateStackHtml(option.plates,selected.type==='bar'?'Lado derecho':'Brazo derecho')+'</div>'+
        (canApply?'<button class="btn ghost sm" data-act="prepare-loading-apply" data-choice="'+choice+'">Usar '+appliedLabel+' en la serie elegida</button>':'')+
        '</div></article>';
    };
    result='<div class="load-result" aria-live="polite">'+(current.result.exact
      ? '<p class="small"><strong>Combinación exacta</strong></p>'+optionHtml('Objetivo',current.result.lower,'lower')
      : '<p class="small"><strong>No hay una combinación exacta con los discos configurados.</strong></p>'+optionHtml('Más cercano por debajo',current.result.lower,'lower')+optionHtml('Más cercano por encima',current.result.upper,'upper'))+
      (pendingApply?'<div class="loading-apply-confirm" role="alert"><p>¿Aplicar <strong>'+pendingWeightLabel+'</strong> a la serie '+(pendingApply.rowIndex+1)+'?'+(pendingUnilateral?' Se copiará a ambos lados.':'')+(pendingHasWeight?' Se reemplazará el peso ya anotado.':'')+'</p><div class="row"><button class="btn sm" data-act="confirm-loading-apply">Confirmar aplicación</button><button class="btn ghost sm" data-act="cancel-loading-apply">Cancelar</button></div></div>':'')+'</div>';
  }
  var rowSelector=activeCalc&&workoutEntry?(canApply?'<label class="field"><span class="lab">Aplicar a serie</span><select class="txt" data-loading-row>'+rowOptions+'</select></label>':'<p class="small muted">Añade una serie normal para poder aplicar una carga desde aquí.</p>'):'';
  var targetActions=workoutEntry?quickChoices:'';
  return '<section class="load-calculator"><h3 id="loading-calculator-title">Calculadora de discos</h3><p class="small muted">Calcula una combinación orientativa; verifica los discos y la carga real del equipo antes de usarla.</p>'+
    '<label class="field"><span class="lab">Barra o máquina</span><select class="txt" data-cfg="loadToolId" data-id="'+esc(ex.id)+'">'+options+'</select></label>'+
    rowSelector+
    '<label class="field"><span class="lab">'+(selected.type==='bar'?'Peso total objetivo':'Peso objetivo por brazo')+' ('+weightUnitLabel()+')</span><input class="txt" inputmode="decimal" data-loading-target value="'+esc(targetValue)+'" id="'+inputId+'"></label>'+targetActions+
    '<button class="btn ghost sm" data-act="calculate-loading" data-id="'+esc(ex.id)+'">Calcular discos</button>'+result+'</section>';
}
function workoutCalculatorSheetHtml(){
  var calc=S.loadingCalc;
  if(!calc||!calc.open||!calc.exId) return '';
  var ex=exById(calc.exId);
  if(!ex) return '';
  return '<div class="loading-sheet-layer"><button class="loading-sheet-backdrop" data-act="close-loading-calculator" aria-label="Cerrar calculadora"></button>'+
    '<section class="loading-sheet" role="dialog" aria-modal="true" aria-labelledby="loading-calculator-title"><div class="loading-sheet-grip" aria-hidden="true"></div>'+
    '<button class="loading-sheet-close" data-act="close-loading-calculator" aria-label="Cerrar calculadora">×</button>'+
    '<p class="loading-sheet-exercise">'+esc(ex.name)+'</p>'+loadingCalculatorHtml(ex)+'</section></div>';
}
function exDetail(ex){
  var hist = entriesFor(ex.id);
  var records = personalRecords(ex);
  var warmCfg = warmupSettings(ex);
  var substitutionFiltersForExercise=substitutionFilter('editor',ex.id);
  var substituteChoices=Object.keys(S.profile.exercises).filter(function(id){return id!==ex.id&&!S.profile.exercises[id].archived;})
    .sort(function(a,b){return exName(a).localeCompare(exName(b),'es');});
  var visibleSubstituteChoices=filteredSubstitutions(ex.id,'editor',ex.id);
  var hiddenSelectedSubstitutions=(ex.substitutions||[]).filter(function(id){return substituteChoices.indexOf(id)>=0&&visibleSubstituteChoices.indexOf(id)<0;});
  var recordHtml = records.weight || records.reps || (records.estimated && records.estimated.value !== null) ? '<div class="record-grid">' +
    (records.weight ? '<div><span>Mayor peso</span><strong>' + weightText(records.weight.value) + '</strong><small>' + esc(dFmt(records.weight.date)) + '</small></div>' : '') +
    (records.reps ? '<div><span>Más reps en una serie</span><strong>' + records.reps.value + ' reps</strong><small>' + esc(dFmt(records.reps.date)) + '</small></div>' : '') +
    (records.estimated && records.estimated.value !== null ? '<div><span>Mejor serie estimada</span><strong>' + weightText(records.estimated.value) + '</strong><small>' + esc(dFmt(records.estimated.date)) + '</small></div>' : '') + '</div>' : '<p class="small muted">Los récords aparecerán después de registrar series normales.</p>';
  var pts = hist.map(function(h){
    var sets=effectiveSetsFor(ex,h.sets,h.date).filter(function(s){ return countsForProgress(s) && Number(s.w)>0 && Number(s.r)>0; });
    var y=null;
    if(S.progressMetric==='weight') y=sets.length?fromKg(Math.max.apply(null,sets.map(function(s){ return Number(s.w); }))):null;
    if(S.progressMetric==='volume') y=sets.length?volumeInCurrentUnit(sets.reduce(function(total,s){ return total+Number(s.w)*Number(s.r); },0)):null;
    if(S.progressMetric==='estimated'){ var estimated=estimatedEx1rm(ex,sets); y=estimated===null?null:fromKg(estimated); }
    return y!==null ? {label:dFmt(h.date),y:y} : null;
  }).filter(Boolean);
  var metricLabels={weight:'Peso máximo',estimated:'1RM estimado',volume:'Carga × reps'};
  var chartControls='<div class="seg" role="group" aria-label="Métrica de progreso">'+
    ['weight','estimated','volume'].map(function(metric){ return '<button data-act="progress-metric" data-metric="'+metric+'" aria-pressed="'+(S.progressMetric===metric)+'">'+esc(metricLabels[metric])+'</button>'; }).join('')+'</div>';
  var rows = hist.slice(-5).reverse().map(function(h){
    return '<tr><td class="num">' + esc(dFmt(h.date)) + '</td><td>' + esc(setsText(h.sets, true)) + '</td></tr>';
  }).join('');
  var f = function(key, label, val, step){
    var weightSetting=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(key);
    return '<div class="field"><label class="lab" for="cfg-' + key + '">' + label + '</label><input id="cfg-' + key + '" class="txt" inputmode="decimal" data-cfg="' + key + '" data-id="' + esc(ex.id) + '" value="' + esc(weightSetting?weightInput(val):String(val).replace('.', ',')) + '">' + weightSettingHelpHtml(key) + '</div>';
  };
  var muscleSummaryText = exerciseMuscleSummary(ex);
  return '<div class="list" style="gap:14px"><div><p class="sec-title" style="margin-bottom:6px">Récords personales</p>' + recordHtml + '</div><div><p class="sec-title" style="margin-bottom:6px">Progreso</p>' + chartControls + chartSvg(pts,S.progressMetric==='volume'?weightUnitLabel()+'·reps':weightUnitLabel()) +
    '<p class="muted small">Peso × (1 + (reps + RIR) ÷ 30), ' + (ex.unilateral ? 'mejor estimado del lado más débil por entreno.' : 'mejor serie de cada entreno.') + '</p></div>' +
    (rows ? '<div class="scroll-x"><table class="table"><thead><tr><th>Fecha</th><th>Series</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
    '<div><p class="sec-title" style="margin-bottom:8px">Reglas de este ejercicio</p><div class="field"><span class="lab">Qué activa</span><p class="small muted">' + esc(muscleSummaryText) + '</p></div>'+
      setPlanEditorHtml(ex,'exercise',0)+
      '<details class="exercise-advanced-settings" data-preserve-open="exercise-advanced-'+esc(ex.id)+'"><summary>Opciones avanzadas</summary><div class="exercise-advanced-content"><div class="fields">' +
      f('inc', 'Salto de progresión (' + weightUnitLabel() + ')', ex.inc) + f('loadStep', 'Peso disponible cada (' + weightUnitLabel() + ')', exerciseLoadStep(ex)) + f('maxProgressIncrease', 'Salto máximo aceptable (' + weightUnitLabel() + ', 0 = sin límite)', Number(ex.maxProgressIncrease)||0) + f('warmupStep', 'Incremento para redondear (' + weightUnitLabel() + ')', warmCfg.warmupStep) +
      '<div class="field"><label class="lab" for="cfg-progressionMode">Estrategia de progresión</label><select id="cfg-progressionMode" class="txt" data-cfg="progressionMode" data-id="' + esc(ex.id) + '"><option value="double"' + (ex.progressionMode === 'weight' ? '' : ' selected') + '>Doble: sumar reps y luego peso</option><option value="weight"' + (ex.progressionMode === 'weight' ? ' selected' : '') + '>Peso primero: subir al cumplir el mínimo de reps</option></select><p class="small muted">El límite de salto deja el peso igual si el siguiente incremento supera el máximo que toleras.</p></div>' +
      '<div class="field"><label class="lab" for="cfg-warmupMode">Peso de aproximación</label><select id="cfg-warmupMode" class="txt" data-cfg="warmupMode" data-id="' + esc(ex.id) + '"><option value="auto"' + (warmCfg.warmupMode === 'auto' ? ' selected' : '') + '>Calcular automáticamente</option><option value="manual"' + (warmCfg.warmupMode === 'manual' ? ' selected' : '') + '>Anotar manualmente</option></select></div></div>' +
      '<div class="fields"><div class="field"><label class="lab" for="cfg-unilateral">Ejecución</label><select id="cfg-unilateral" class="txt" data-cfg="unilateral" data-id="' + esc(ex.id) + '"><option value="false"' + (ex.unilateral ? '' : ' selected') + '>Bilateral</option><option value="true"' + (ex.unilateral ? ' selected' : '') + '>Unilateral · ambos lados</option></select></div></div></div></details>' +
      '<div class="fields"><div class="field"><label class="lab" for="cfg-equipment">Equipo</label><select id="cfg-equipment" class="txt" data-cfg="equipment" data-id="' + esc(ex.id) + '">' + Object.keys(EQUIPMENT_TYPES).map(function(id){return '<option value="' + id + '"' + (exerciseEquipment(ex)===id?' selected':'') + '>' + esc(EQUIPMENT_TYPES[id]) + '</option>';}).join('') + '</select></div><div class="field"><label class="lab" for="cfg-muscle-group">Grupo muscular principal</label><select id="cfg-muscle-group" class="txt" data-cfg="muscle-group" data-id="' + esc(ex.id) + '">' + muscleGroupOptions(SobrecargaEngine.muscleGroupId(muscleId(ex))) + '</select><details class="muscle-advanced"><summary>Elegir músculo específico (avanzado)</summary><label class="lab" for="cfg-muscle">Porción o músculo</label><select id="cfg-muscle" class="txt" data-cfg="muscle" data-id="' + esc(ex.id) + '">' + muscleOptions(ex.muscle) + '</select></details>' + (LEGACY_MUSCLE_IDS[ex.muscle] ? '<p class="small warn-text">Este ejercicio tenía un grupo general antiguo. Revisa y elige la porción muscular más exacta antes de usar el volumen.</p>' : '') + '</div></div>' +
      '<fieldset class="field"><legend class="lab">Músculos secundarios</legend><p class="small muted">Fuente: ' + esc(muscleAssignmentSourceLabel(ex)) + '. Cada serie efectiva secundaria aporta 0,5 serie equivalente estimada (no se suma a carga × reps). Revisa la sugerencia y edítala según tu técnica.</p><div class="secondary-muscle-grid">' + Object.keys(MUSCLES).filter(function(id){ return id !== 'unassigned'; }).map(function(id){
        var selected = normalizedSecondaryMuscles(ex).indexOf(id) >= 0;
        return '<label class="secondary-muscle-option"><input type="checkbox" data-cfg="secondary-muscle" data-id="' + esc(ex.id) + '" value="' + esc(id) + '"' + (selected ? ' checked' : '') + '> <span>' + esc(MUSCLES[id]) + '</span></label>';
      }).join('') + '</div></fieldset>' +
      '<fieldset class="field"><legend class="lab">Ejercicios alternativos</legend><p class="small muted">Elige ejercicios disponibles para sustituir este movimiento solo en una sesión; no se modificará la rutina automáticamente. Filtra por equipo y grupo muscular para encontrar opciones.</p><div class="substitution-filters"><label class="field"><span class="lab">Equipo</span><select class="txt" data-substitution-filter="equipment" data-kind="editor" data-id="' + esc(ex.id) + '">' + equipmentFilterOptions(substitutionFiltersForExercise.equipment) + '</select></label><label class="field"><span class="lab">Grupo muscular</span><select class="txt" data-substitution-filter="muscle" data-kind="editor" data-id="' + esc(ex.id) + '">' + muscleGroupFilterOptions(substitutionFiltersForExercise.muscle) + '</select></label></div><div class="secondary-muscle-grid" data-substitution-editor="' + esc(ex.id) + '">' + (visibleSubstituteChoices.length ? visibleSubstituteChoices.map(function(id){return '<label class="secondary-muscle-option"><input type="checkbox" data-cfg="substitution" data-id="' + esc(ex.id) + '" value="' + esc(id) + '"' + ((ex.substitutions||[]).indexOf(id)>=0?' checked':'') + '> <span>' + esc(substitutionExerciseLabel(id)) + '</span></label>';}).join('') : '<span class="small muted">No hay ejercicios con esos filtros. Usa «Todo el equipo» y «Todos los grupos» o añade más ejercicios.</span>') + '</div>' + (hiddenSelectedSubstitutions.length?'<p class="small muted">'+hiddenSelectedSubstitutions.length+' alternativa'+(hiddenSelectedSubstitutions.length===1?' seleccionada':'s seleccionadas')+' quedan guardadas fuera de estos filtros.</p>':'') + '<p class="small muted">' + (substituteChoices.length?'Mostrando '+visibleSubstituteChoices.length+' de '+substituteChoices.length+' ejercicios disponibles.':'Añade otro ejercicio para definir una alternativa.') + '</p></fieldset>' +
      '<details class="exercise-advanced-settings" data-preserve-open="exercise-advanced-load-'+esc(ex.id)+'"><summary>Más ajustes de carga</summary><div class="exercise-advanced-content"><div class="field"><label class="lab" for="cfg-loadMode">Tipo de carga</label><select id="cfg-loadMode" class="txt" data-cfg="loadMode" data-id="' + esc(ex.id) + '"><option value="external"' + (ex.loadMode !== 'bodyweight' ? ' selected' : '') + '>Peso externo</option><option value="bodyweight"' + (ex.loadMode === 'bodyweight' ? ' selected' : '') + '>Peso corporal + carga añadida</option></select></div>' + (ex.loadMode === 'bodyweight' ? f('bodyweightPercent','Porcentaje del peso corporal que se desplaza',ex.bodyweightPercent === undefined ? 100 : ex.bodyweightPercent) + '<p class="small muted">Por ejemplo, usa cerca de 67 % para flexiones; puedes ajustarlo por ejercicio.</p>' : '') + ((Number(ex.warmupSets) || 0) ? '<div class="field"><span class="lab">Porcentaje de cada aproximación</span><div class="efforts">' + warmCfg.warmupPercents.map(function(percent, index){
        return '<label class="field"><span class="lab">Serie ' + (index+1) + ' · %</span><input class="in" inputmode="decimal" data-cfg="warmupPercent" data-id="' + esc(ex.id) + '" data-k="' + index + '" value="' + esc(String(percent).replace('.', ',')) + '"></label>';
      }).join('') + '</div></div>' : '') + '</div></details></div>' +
    loadingCalculatorHtml(ex) +
    (S.confirm === 'arch:' + ex.id
      ? '<button class="btn danger sm" data-act="archive-ok" data-id="' + esc(ex.id) + '">Confirmar: archivar</button>'
      : '<button class="btn ghost sm" data-act="archive" data-id="' + esc(ex.id) + '">Archivar ejercicio</button>') + '</div>';
}
function viewEj(){
  return ExerciseList.render(S,{
    lastDate:lastDate,
    exById:exById,
    searchText:function(id){var exercise=exById(id);return [exercise.name,equipmentLabel(exercise),exerciseMuscleSummary(exercise)].join(' ');},
    planFor:planFor,
    weightText:weightText,
    esc:esc,
    chip:chip,
    barHtml:barHtml,
    exDetail:exDetail
  });
}
function viewHist(){
  var editingSession=S.sessionEdit&&(S.sessions.find(function(session){return session.id===S.sessionEdit.id;})||S.sessionEdit.session);
  if(editingSession){
    return '<div class="detail-page history-session-edit-page"><div class="detail-page-header">'+
      '<button class="text-button detail-page-back" data-act="session-edit-cancel" aria-label="Volver al entreno">‹</button>'+
      '<div class="detail-page-title"><h2>Editar entreno</h2><small>'+esc(dFmt(editingSession.date,{weekday:'long',day:'numeric',month:'long'}))+'</small></div></div>'+
      sessionEditorHtml(editingSession)+'</div>';
  }
  var selectedSession=S.historyDetailId&&S.sessions.find(function(session){return session.id===S.historyDetailId;});
  if(selectedSession) return historySessionDetailHtml(selectedSession);
  var total=S.sessions.length;
  var ss=filteredHistorySessions();
  var out = '<div class="head-row"><h2>Historial</h2><span class="num muted" id="history-count">' + ss.length + ' de ' + total + ' entreno' + (total === 1 ? '' : 's') + '</span></div>';
  if(!total) return out + '<div class="card"><p>Cuando termines tu primer entreno aparecerá aquí.</p><button class="btn" data-act="tab" data-tab="hoy">Empezar un entreno</button></div>';
  return out + '<details class="card history-tools"'+(S.historyQuery||S.historyRange!=='all'?' open':'')+'><summary><span><strong>Buscar y filtrar</strong><small>'+esc(S.historyQuery|| (S.historyRange==='all'?'Todo el historial':S.historyRange+' días'))+'</small></span><span class="history-tools-chevron" aria-hidden="true">⌄</span></summary><div class="history-tools-fields"><label class="field"><span class="lab">Buscar entreno, ejercicio o rutina</span><input class="txt" data-history-search type="search" autocomplete="off" placeholder="Ej. Press banca" value="' + esc(S.historyQuery) + '"></label>' +
    '<label class="field"><span class="lab">Periodo</span><select class="txt" data-history-range><option value="all"' + (S.historyRange==='all'?' selected':'') + '>Todo el historial</option><option value="90"' + (S.historyRange==='90'?' selected':'') + '>Últimos 90 días</option><option value="30"' + (S.historyRange==='30'?' selected':'') + '>Últimos 30 días</option><option value="7"' + (S.historyRange==='7'?' selected':'') + '>Últimos 7 días</option></select></label></div></details>' +
    '<div id="history-summary">' + historySummaryHtml(ss) + '</div>' +
    '<div id="history-list">' + historyListHtml(ss) + '</div>';
}
function historyWindowBounds(days,today){
  return History.windowBounds(days,today);
}
function historyQueryMatches(session,query){
  if(!query) return true;
  var readableDate=dFmt(session.date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  var searchable=[session.date,readableDate,session.routineName||''].concat(session.entries.map(function(entry){ return exName(entry.exId); })).join(' ').toLocaleLowerCase('es');
  return searchable.indexOf(query)>=0;
}
function historySessionsInWindow(start,end,query){
  return S.sessions.filter(function(session){
    return session.date>=start && session.date<=end && historyQueryMatches(session,query);
  });
}
function filteredHistorySessions(){
  var query=S.historyQuery.trim().toLocaleLowerCase('es');
  var matches;
  if(S.historyRange==='all') matches=S.sessions.filter(function(session){ return historyQueryMatches(session,query); });
  else {
    var window=historyWindowBounds(Number(S.historyRange),iso(new Date()));
    matches=historySessionsInWindow(window.start,window.end,query);
  }
  return matches.sort(function(a,b){ return a.date===b.date ? (b.ts||0)-(a.ts||0) : (a.date<b.date?1:-1); });
}
function historyAggregate(sessions){
  return History.aggregate(sessions,sessionStats);
}
function historyTrend(current,previous){
  return History.trend(current,previous);
}
function weeklyProgressStatus(current,previous){
  function metricDelta(currentValue, previousValue, label, formatter){
    var currentNum = Number(currentValue || 0);
    var previousNum = Number(previousValue || 0);
    if(previousNum === 0){
      if(currentNum === 0) return label + ': sin cambios';
      return label + ': +' + formatter(currentNum) + ' nuevo';
    }
    var delta = currentNum - previousNum;
    var percent = Math.round((delta / previousNum) * 100);
    var sign = percent > 0 ? '+' : '';
    return label + ': ' + sign + percent + '% (' + formatter(currentNum) + ' vs ' + formatter(previousNum) + ')';
  }
  function trendDetail(){
    if(!previous || previous.sessions === 0 || (previous.volume === 0 && previous.effectiveSets === 0 && previous.sessions === 0)){
      return 'Sin comparación previa. Añade otra semana para ver el cambio real en carga y volumen.';
    }
    var parts = [];
    if(current.sessions !== previous.sessions) parts.push(metricDelta(current.sessions, previous.sessions, 'entrenos', function(value){ return String(value); }));
    if(current.volume !== previous.volume) parts.push(metricDelta(current.volume, previous.volume, 'volumen', function(value){ return new Intl.NumberFormat('es-CL',{maximumFractionDigits:0}).format(Math.round(value)); }));
    if(current.effectiveSets !== previous.effectiveSets) parts.push(metricDelta(current.effectiveSets, previous.effectiveSets, 'series', function(value){ return String(value); }));
    if(!parts.length) parts.push('mantienes la misma línea');
    return parts.join(' · ');
  }
  if(!previous || previous.sessions === 0 || previous.volume === 0 && previous.effectiveSets === 0){
    return {status:'igual', label:'Sin comparación previa', detail:'Hay suficientes datos para comparar; añade otra semana y la tendencia aparece aquí.'};
  }
  var score = (Number(current.volume || 0) / Math.max(Number(previous.volume || 0), 1)) * 0.7 +
    (Number(current.effectiveSets || 0) / Math.max(Number(previous.effectiveSets || 0), 1)) * 0.3;
  if(score >= 1.12){
    return {status:'mejor', label:'Mejor', detail:'La semana va mejor que la anterior · ' + trendDetail()};
  }
  if(score <= 0.88){
    return {status:'peor', label:'Peor', detail:'La semana va peor que la anterior · ' + trendDetail()};
  }
  return {status:'igual', label:'Igual', detail:'La semana mantiene la misma tendencia que la anterior · ' + trendDetail()};
}
function weeklyTrendSummaryHtml(currentStats, previousStats){
  var trend = weeklyProgressStatus(currentStats, previousStats);
  return '<div class="home-week-trend"><div class="home-week-trend-head"><strong>' + esc(trend.label) + '</strong></div><small>' + esc(trend.detail) + '</small></div>';
}
function historySummaryHtml(matches){
  var current=historyAggregate(matches), trendHtml='';
  if(S.historyRange!=='all'){
    var window=historyWindowBounds(Number(S.historyRange),iso(new Date()));
    var previous=historyAggregate(historySessionsInWindow(window.previousStart,window.previousEnd,S.historyQuery.trim().toLocaleLowerCase('es')));
    trendHtml='<p class="small muted">Comparación con los '+S.historyRange+' días anteriores · entrenos: '+esc(historyTrend(current.sessions,previous.sessions))+' · series efectivas: '+esc(historyTrend(current.effectiveSets,previous.effectiveSets))+' · volumen: '+esc(historyTrend(current.volume,previous.volume))+'</p>';
  }
  return '<section class="card history-summary"><div class="history-summary-heading"><div><p class="eyebrow">Resumen del periodo</p><h3>Tu actividad</h3></div><span class="history-summary-mark" aria-hidden="true">↗</span></div><div class="summary-stats"><div><strong>'+current.sessions+'</strong><span>entrenos</span></div><div><strong>'+current.effectiveSets+'</strong><span>series efectivas</span></div><div><strong>'+volumeText(current.volume)+' '+weightUnitLabel()+'·reps</strong><span>carga × reps</span></div><div><strong>'+humanDuration(current.duration)+'</strong><span>duración acumulada</span></div></div>'+trendHtml+'</section>';
}
function routineItemsFromSession(session,exerciseMap){
  return session.entries.reduce(function(items,entry){
    var exercise=exerciseMap[entry.exId];
    if(!exercise || exercise.archived) return items;
    var config=Object.assign({},exercise,entry.cfg||{}), groups=[], groupByKey={}, legacyRunType=null, legacyRunKey=null, legacyRunIndex=0;
    entry.sets.forEach(function(set,index){
      var type=setType(set), key;
      if(set.slotId){
        key='slot:'+set.slotId;legacyRunType=null;legacyRunKey=null;
      }else if(type==='dropset'||type==='restpause'){
        if(legacyRunType!==type||!legacyRunKey){
          legacyRunType=type;legacyRunKey='legacy:'+type+':'+(legacyRunIndex++);
        }
        key=legacyRunKey;
      }else{
        legacyRunType=null;legacyRunKey=null;
        key=exercise.unilateral&&set.pair!==undefined?'pair:'+set.pair+':'+type:'row:'+index;
      }
      if(!groupByKey[key]){
        groupByKey[key]={key:key,type:type,sets:[]};
        groups.push(groupByKey[key]);
      }
      groupByKey[key].sets.push(set);
    });
    groups=groups.filter(function(group){
      if(!exercise.unilateral) return true;
      var sides={};
      group.sets.forEach(function(set){if(set.side==='left'||set.side==='right') sides[set.side]=true;});
      return sides.left&&sides.right;
    });
    var progressionIndex=0;
    var setPlan=groups.map(function(group,index){
      var first=group.sets[0], type=group.type;
      var progression=typeof first.progression==='boolean'?first.progression:(type==='normal'||type==='topset');
      var targetRir=Number.isFinite(Number(first.targetRir))?Number(first.targetRir):
        (config.efforts&&config.efforts[progressionIndex]!==undefined?Number(config.efforts[progressionIndex]):2);
      if(progression) progressionIndex++;
      var stageCount=group.sets.length;
      if(exercise.unilateral) stageCount=stageCount/2;
      var slot={
        id:typeof first.slotId==='string'&&first.slotId?first.slotId:'slot_'+index,
        type:type,
        repsMin:Number(first.targetMin)||Number(config.min)||8,
        repsMax:Number(first.targetMax)||Number(config.max)||12,
        targetRir:targetRir,
        loadPercent:Number(first.loadPercent)||100,
        progression:progression
      };
      if(type==='dropset'){slot.stages=Math.min(6,Math.max(3,stageCount));slot.reductionPercent=20;}
      if(type==='restpause') slot.stages=Math.max(1,Math.min(4,stageCount));
      return slot;
    });
    var workSlots=setPlan.filter(function(slot){return slot.type!=='warmup';});
    if(!workSlots.length) return items;
    if(!setPlan.some(function(slot){return slot.progression;})) workSlots[0].progression=true;
    var item={
      exId:entry.exId,
      setPlan:setPlan,
      min:Number(config.min)||1,
      max:Number(config.max)||20,
      inc:Number(config.inc)>0?Number(config.inc):2.5,
      loadStep:Number(config.loadStep)>0?Number(config.loadStep):exerciseLoadStep(exercise),
      unilateral:!!exercise.unilateral,
      efforts:Array.isArray(config.efforts)?config.efforts.slice():[]
    };
    var progressionSlots=workSlots.filter(function(slot){return slot.progression;});
    item.sets=progressionSlots.length||workSlots.length;
    item.warmupSets=setPlan.filter(function(slot){return slot.type==='warmup';}).length;
    item.specialSets=workSlots.filter(function(slot){return SPECIAL_SET_TYPES.includes(slot.type);}).map(function(slot){return slot.type;});
    item.min=Number(progressionSlots[0]&&progressionSlots[0].repsMin)||item.min;
    item.max=Number(progressionSlots[0]&&progressionSlots[0].repsMax)||item.max;
    item.efforts=progressionSlots.map(function(slot){return slot.targetRir;});
    Object.assign(item,warmupSettings(Object.assign({},config,{warmupSets:item.warmupSets})));
    items.push(item);
    return items;
  },[]);
}
function historyCardHtml(s){
    var total = 0; s.entries.forEach(function(e){
      if(e.unilateral) total += Object.keys(e.sets.reduce(function(pairs, set){ if(set.pair !== undefined) pairs[set.pair] = true; return pairs; }, {})).length;
      else total += e.sets.length;
    });
    var sessionStatsValue=sessionStats(s), peakWeight=null;
    s.entries.forEach(function(entry){
      entry.sets.forEach(function(set){
        if(!validWeight(set.w)) return;
        var value=Number(set.w);
        if(peakWeight===null||value>peakWeight) peakWeight=value;
      });
    });
    var quickMetrics='<small class="history-session-metrics"><span>Máx. '+(peakWeight===null?'—':esc(weightText(peakWeight)))+'</span><span>Volumen '+esc(volumeText(sessionStatsValue.volume))+' '+weightUnitLabel()+'·reps</span><span>'+sessionStatsValue.effectiveSets+' efectivas</span></small>';
    var duration = Number(s.durationMs) > 0 ? humanDuration(s.durationMs) : 'Sin duración';
    return '<article class="card history-session-card" data-history-session="'+esc(s.id)+'"><button type="button" class="history-session-summary" data-act="history-session-open" data-id="'+esc(s.id)+'" aria-label="Ver entreno del '+esc(dFmt(s.date, {weekday:'long', day:'numeric', month:'long'}))+'"><span><strong>' + esc(dFmt(s.date, {weekday:'long', day:'numeric', month:'long'})) + '</strong>' +
      '<small class="history-session-meta"><span>' + s.entries.length + ' ejercicio' + (s.entries.length === 1 ? '' : 's') + '</span><span>' + total + ' series</span><span>' + duration + '</span>' + (s.routineName ? '<span>' + esc(s.routineName) + '</span>' : '') + (s.demo ? '<span>ejemplo</span>' : '') + '</small>'+quickMetrics+'</span><span class="history-session-chevron" aria-hidden="true">›</span></button></article>';
}
function historySessionExercisesHtml(s){
    return s.entries.map(function(e){
      var rests=e.sets.map(function(set){ return set.restMs; }).filter(function(value){ return Number(value)>0; });
      var avg=rests.length ? Math.round(rests.reduce(function(sum,value){ return sum+Number(value); },0)/rests.length/1000) : 0;
      return '<div class="history-exercise"><strong>' + esc(exName(e.exId)) + '</strong><div class="small muted">' + esc(setsText(e.sets, true)) + (avg ? ' · descanso medio ' + humanDuration(avg*1000) : '') + '</div>'+entryTypeBreakdownHtml(e,s.date)+'</div>';
    }).join('');
}
function historySessionDetailHtml(s){
    var stats=sessionStats(s), peakWeight=null;
    s.entries.forEach(function(entry){
      entry.sets.forEach(function(set){
        if(validWeight(set.w)&&(peakWeight===null||Number(set.w)>peakWeight)) peakWeight=Number(set.w);
      });
    });
    var dateLabel=dFmt(s.date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    var duration=Number(s.durationMs)>0?humanDuration(s.durationMs):'Sin duración';
    var confirmDelete=S.confirm==='sess:'+s.id;
    return '<div class="detail-page history-session-detail" data-session-detail="'+esc(s.id)+'"><div class="detail-page-header">'+
      '<button class="text-button detail-page-back" data-act="history-detail-back" aria-label="Volver al historial">‹</button>'+
      '<div class="detail-page-title"><h2>'+(s.routineName?esc(s.routineName):'Entrenamiento')+'</h2><small>'+esc(dateLabel)+'</small></div>'+
      '<button class="btn sm" data-act="session-edit" data-id="'+esc(s.id)+'">Editar</button></div>'+
      '<section class="card history-detail-overview"><div><strong>'+esc(s.routineName||'Entrenamiento')+'</strong><span>'+s.entries.length+' ejercicio'+(s.entries.length===1?'':'s')+' · '+duration+'</span></div>'+
      '<div class="history-detail-stats"><div><span>Peso máximo</span><strong>'+(peakWeight===null?'—':esc(weightText(peakWeight)))+'</strong></div>'+
      '<div><span>Volumen</span><strong>'+esc(volumeText(stats.volume))+' '+weightUnitLabel()+'·reps</strong></div>'+
      '<div><span>Series efectivas</span><strong>'+stats.effectiveSets+'</strong></div></div></section>'+
      '<section class="history-detail-exercises"><h3>Ejercicios</h3><div class="history-exercises">'+historySessionExercisesHtml(s)+'</div></section>'+
      '<div class="row history-actions">'+(!s.demo?'<button class="btn ghost sm" data-act="session-make-routine" data-id="'+esc(s.id)+'">Guardar como rutina</button>':'')+
      (confirmDelete?'<span class="small warn-text">¿Borrar este entreno? Esta acción no se puede deshacer.</span><button class="btn danger sm" data-act="del-sess-ok" data-id="'+esc(s.id)+'">Confirmar borrado</button><button class="btn ghost sm" data-act="del-sess-cancel">Cancelar</button>':'<button class="btn ghost sm" data-act="del-sess" data-id="'+esc(s.id)+'">Borrar entreno</button>')+'</div></div>';
}
function historyListHtml(matches){
  if(!matches.length) return historyEmptyHtml();
  var groups={},order=[];
  matches.forEach(function(session){
    var month=session.date.slice(0,7);
    if(!groups[month]){groups[month]=[];order.push(month);}
    groups[month].push(session);
  });
  return order.map(function(month){
    var sessions=groups[month],label=dFmt(month+'-01',{month:'long',year:'numeric'});
    return '<section class="history-month"><div class="history-month-heading"><h3>'+esc(label.charAt(0).toLocaleUpperCase('es')+label.slice(1))+'</h3><span>'+sessions.length+' entreno'+(sessions.length===1?'':'s')+'</span></div><div class="list history-month-list">'+sessions.map(historyCardHtml).join('')+'</div></section>';
  }).join('');
}
function historyEmptyHtml(){
  var hasQuery=!!S.historyQuery.trim(), hasRange=S.historyRange!=='all';
  var title=hasQuery?'No encontramos ese entreno':'No hay entrenos en este periodo';
  var detail=hasQuery&&hasRange?'Prueba otro nombre o amplía el periodo.':hasQuery?'Prueba con otro ejercicio, entreno o rutina.':'Amplía el periodo para ver entrenos anteriores.';
  return '<section class="card history-empty"><span aria-hidden="true">⌕</span><h3>'+title+'</h3><p class="small muted">'+detail+'</p><button class="btn ghost sm" data-act="history-reset">Quitar filtros y ver todo</button></section>';
}
function refreshHistoryResults(){
  var list=$('#history-list');
  if(!list) return;
  var matches=filteredHistorySessions();
  list.innerHTML=historyListHtml(matches);
  var summary=$('#history-summary');
  if(summary) summary.innerHTML=historySummaryHtml(matches);
  var count=$('#history-count');
  if(count) count.textContent=matches.length+' de '+S.sessions.length+' entreno'+(S.sessions.length===1?'':'s');
}
function goalProgress(goal){
  var current=Number(goal.current)||0;
  if(goal.type==='exercise-weight' && goal.exerciseId){
    var records=personalRecords(exById(goal.exerciseId)||{}); current=records.weight?Number(records.weight.value):0;
  } else if(goal.type==='sessions'){
    current=S.sessions.length;
  } else if(goal.type==='weekly'){
    var threshold=historyWindowBounds(7,iso(new Date())).start;
    current=S.sessions.filter(function(s){ return s.date>=threshold; }).length;
  }
  var target=Number(goal.target)||0, start=Number(goal.start)||0;
  if(!target) return {current:current,percent:0};
  var span=target-start;
  var percent=span>0?Math.max(0,Math.min(100,Math.round((current-start)/span*100))):(current>=target?100:0);
  if(current>=target) percent=100;
  return {current:current,percent:percent};
}
function goalsHtml(){
  var goals=Object.keys(S.profile.goals||{}).map(function(id){ return S.profile.goals[id]; });
  var cards=goals.map(function(goal){
    var progress=goalProgress(goal), unit=goal.unit||'', complete=progress.current>=Number(goal.target);
    var remaining=Math.max(0,Number(goal.target)-progress.current);
    var isWeightGoal=goal.type==='exercise-weight';
    var currentDisplay=isWeightGoal?fromKg(progress.current):progress.current;
    var targetDisplay=isWeightGoal?fromKg(goal.target):Number(goal.target);
    if(isWeightGoal) unit=weightUnitLabel();
    return '<div class="goal-card"><div class="goal-row"><strong>'+esc(goal.name)+'</strong><button class="mini" data-act="goal-delete" data-id="'+esc(goal.id)+'" aria-label="Eliminar objetivo">×</button></div>' +
      '<div class="goal-row"><span class="small muted">'+fmt(currentDisplay)+(unit?' '+esc(unit):'')+' de '+fmt(targetDisplay)+(unit?' '+esc(unit):'')+' · '+progress.percent+'%</span></div>' +
      '<div class="progress" role="progressbar" aria-label="Progreso de '+esc(goal.name)+'" aria-valuenow="'+progress.percent+'" aria-valuemin="0" aria-valuemax="100"><span style="width:'+progress.percent+'%"></span></div>' +
      '<p class="small '+(complete?'goal-complete':'muted')+'">'+(complete?'Meta alcanzada':'Faltan '+fmt(isWeightGoal?fromKg(remaining):remaining)+(unit?' '+esc(unit):'')+' para alcanzar la meta')+'</p>' +
      (goal.type==='custom' ? '<div class="goal-update"><label class="field"><span class="lab">Progreso actual'+(unit?' · '+esc(unit):'')+'</span><input class="txt" inputmode="decimal" data-goal-current="'+esc(goal.id)+'" value="'+esc(String(progress.current).replace('.',','))+'"></label><button class="btn ghost sm" data-act="goal-update" data-id="'+esc(goal.id)+'">Actualizar progreso</button></div>' : '') +
      '</div>';
  }).join('');
  var exerciseOptions=Object.keys(S.profile.exercises).map(function(id){var ex=S.profile.exercises[id]; return '<option value="'+esc(id)+'">'+esc(ex.name)+'</option>';}).join('');
  var form=S.goalNew ? '<div class="goal-form"><div class="fields"><div class="field"><label class="lab" for="goal-name">Nombre</label><input id="goal-name" class="txt" maxlength="60" placeholder="Ej. Alcanzar 80 '+weightUnitLabel()+' en press banca"></div><div class="field"><label class="lab" for="goal-type">Tipo</label><select id="goal-type" class="txt"><option value="exercise-weight">Peso máximo en ejercicio</option><option value="sessions">Entrenos totales</option><option value="weekly">Entrenos en la última semana</option><option value="custom">Objetivo personalizado</option></select></div><div class="field"><label class="lab" for="goal-target">Meta</label><input id="goal-target" class="txt" inputmode="decimal"></div><div class="field" data-goal-field="exercise"><label class="lab" for="goal-exercise">Ejercicio</label><select id="goal-exercise" class="txt"><option value="">Seleccionar ejercicio</option>'+exerciseOptions+'</select></div><div class="field" data-goal-field="unit" hidden><label class="lab" for="goal-unit">Unidad</label><input id="goal-unit" class="txt" placeholder="Ej. cm, kg o minutos"></div><div class="field" data-goal-field="current" hidden><label class="lab" for="goal-current">Progreso actual</label><input id="goal-current" class="txt" inputmode="decimal" value="0"></div></div><div class="row"><button class="btn sm" data-act="goal-save">Guardar objetivo</button><button class="btn ghost sm" data-act="goal-cancel">Cancelar</button></div></div>' : '';
  return '<section class="card"><p class="sec-title">Objetivos</p>'+ (cards||'<p class="small muted">Todavía no tienes objetivos.</p>') + form + (S.goalNew?'':'<button class="btn ghost sm" data-act="goal-new">Añadir objetivo</button>')+'</section>';
}
function updateGoalFormFields(){
  var type=$('#goal-type'); if(!type) return;
  var exerciseField=$('[data-goal-field="exercise"]'), unitField=$('[data-goal-field="unit"]'), currentField=$('[data-goal-field="current"]');
  var exercise=type.value==='exercise-weight', custom=type.value==='custom';
  if(exerciseField) exerciseField.hidden=!exercise;
  if(unitField) unitField.hidden=!custom;
  if(currentField) currentField.hidden=!custom;
}
function profileSummary(){
  var totalVolume=0, totalDuration=0;
  S.sessions.forEach(function(session){ var stats=sessionStats(session); totalVolume+=stats.volume; totalDuration+=Number(session.durationMs)||0; });
  var sorted=S.sessions.slice().sort(function(a,b){return (b.date||'').localeCompare(a.date||'');});
  var recentStart=historyWindowBounds(7,iso(new Date())).start;
  var recent=sorted.filter(function(session){return session.date>=recentStart;});
  var latestWeight=S.profile.measurements.slice().filter(function(m){return m.values&&Number.isFinite(Number(m.values.weight));}).sort(function(a,b){return b.date.localeCompare(a.date);})[0];
  var effectiveSets=0; S.sessions.forEach(function(session){session.entries.forEach(function(entry){effectiveSets+=entryEffectiveSets(entry);});});
  var uniqueExercises={}; S.sessions.forEach(function(session){session.entries.forEach(function(entry){uniqueExercises[entry.exId]=(uniqueExercises[entry.exId]||0)+1;});});
  var start=new Date(); start.setDate(start.getDate()-((start.getDay()+6)%7)); start.setHours(0,0,0,0);
  var weekStart=iso(start), weekEnd=iso(new Date());
  var week=S.sessions.filter(function(session){return session.date>=weekStart&&session.date<=weekEnd;});
  return '<section class="card"><p class="sec-title">Resumen personal</p><div class="weekly-stats">'+
    '<div class="weekly-stat"><span>Entrenos</span><strong>'+S.sessions.length+'</strong><small>'+recent.length+' últimos 7 días</small></div>'+
    '<div class="weekly-stat"><span>Ejercicios usados</span><strong>'+Object.keys(uniqueExercises).length+'</strong><small>'+effectiveSets+' series efectivas totales</small></div>'+
    '<div class="weekly-stat"><span>Carga × reps</span><strong>'+volumeText(totalVolume)+' '+weightUnitLabel()+'·reps</strong><small>'+humanDuration(totalDuration)+' acumulados</small></div>'+
    '<div class="weekly-stat"><span>Peso corporal</span><strong>'+ (latestWeight?weightText(latestWeight.values.weight):'—')+'</strong><small>'+ (latestWeight?esc(dFmt(latestWeight.date)):'Sin medir')+'</small></div></div></section>'+weeklyMuscleSummaryHtml(week)+recoveryHtml()+goalsHtml();
}
function viewProfile(){
  return Profile.render({
    state:S,
    measurementFields:MEASUREMENT_FIELDS,
    helpers:{
      profileSummary:profileSummary,
      validWeight:validWeight,
      countsForProgress:countsForProgress,
      exById:exById,
      effectiveWeight:effectiveWeight,
      dFmt:dFmt,
      esc:esc,
      volumeText:volumeText,
      weightUnitLabel:weightUnitLabel,
      iso:iso,
      weightInput:weightInput,
      fmt:fmt,
      fromKg:fromKg,
      chartSvg:chartSvg
    }
  });
}
function viewSet(){
  return Settings.render({
    state:S,
    firebaseEnabled:!!Store.firebaseAuth,
    helpers:{
      fmt:fmt,
      esc:esc,
      loadToolSettingsHtml:loadToolSettingsHtml,
      goalsHtml:goalsHtml,
      backupStatusHtml:backupStatusHtml,
      hasAutoBackup:hasAutoBackup
    }
  });
}

/* ---------- datos de ejemplo ---------- */
function buildDemo(){
  return SobrecargaDemo.buildDemo();
}
function loadDemo(){
  var demoScope=storageScopeGeneration;
  var previousProfile=clone(S.profile), previousSessions=clone(S.sessions);
  var previousSessionsById={};
  previousSessions.forEach(function(session){ previousSessionsById[session.id]=session; });
  var d = buildDemo();
  Object.keys(d.ex).forEach(function(k){ S.profile.exercises[k] = d.ex[k]; });
  Object.keys(d.routines).forEach(function(k){ S.profile.routines[k] = d.routines[k]; });
  d.sessions.forEach(function(s){ S.sessions = S.sessions.filter(function(x){ return x.id !== s.id; }); S.sessions.push(s); });
  var persistSessions=function(){
    if(!['db','cloud'].includes(S.kind)) return Promise.resolve();
    return d.sessions.reduce(function(queue,session){
      return queue.then(function(){
        if(!isCurrentStorageScope(demoScope)) return Promise.reject(new Error('La cuenta cambió durante la carga de ejemplos'));
        return Store.saveSession(session);
      });
    },Promise.resolve());
  };
  return Store.saveProfileNow().then(persistSessions).then(function(){
    if(!isCurrentStorageScope(demoScope)) return false;
    S.tab='hoy'; render();
    toast('Datos de ejemplo cargados. Quítalos cuando quieras en Ajustes.');
    return true;
  }).catch(function(error){
    if(!isCurrentStorageScope(demoScope)) return false;
    console.error('No se pudieron guardar los datos de ejemplo',error);
    S.profile=previousProfile; S.sessions=previousSessions;
    var cleanup=['db','cloud'].includes(S.kind)
      ? Promise.all(d.sessions.map(function(session){
          var previous=previousSessionsById[session.id];
          var rollback=previous ? Store.saveSession(previous) : Store.deleteSessions([session.id]);
          return rollback.catch(function(rollbackError){
            console.error('No se pudo revertir el entreno de ejemplo '+session.id,rollbackError);
          });
        }))
      : Promise.resolve();
    return cleanup.then(function(){
      return Store.saveProfileNow().catch(function(rollbackError){
        console.error('No se pudo restaurar el perfil previo a los datos de ejemplo',rollbackError);
      });
    }).then(function(){
      render(); toast('No se pudieron guardar los datos de ejemplo');
      return false;
    });
  });
}
function clearDemo(){
  var demoScope=storageScopeGeneration;
  var ids = S.sessions.filter(function(s){ return s.demo; }).map(function(s){ return s.id; });
  return Store.deleteSessions(ids).then(function(){
    if(!isCurrentStorageScope(demoScope)) return false;
    S.sessions = S.sessions.filter(function(s){ return !s.demo; });
    Object.keys(S.profile.exercises).forEach(function(k){
      var e = S.profile.exercises[k];
      if(e.demo && !S.sessions.some(function(s){ return s.entries.some(function(x){ return x.exId === k; }); })) delete S.profile.exercises[k];
    });
    Object.keys(S.profile.routines).forEach(function(k){ if(S.profile.routines[k].demo) delete S.profile.routines[k]; });
    S.draft.entries = S.draft.entries.filter(function(en){ return !!exById(en.exId); }); saveDraft();
    return Store.saveProfileNow();
  }).then(function(){
    if(!isCurrentStorageScope(demoScope)) return false;
    render(); toast('Datos de ejemplo eliminados'); return true;
  }).catch(function(error){
    if(!isCurrentStorageScope(demoScope)) return false;
    console.error('No se pudieron eliminar todos los datos de ejemplo',error);
    render(); return false;
  });
}
function deleteSession(id){
  var deleteScope=storageScopeGeneration;
  return Store.deleteSessions([id]).then(function(){
    if(!isCurrentStorageScope(deleteScope)) return false;
    var previous=S.sessions;
    S.sessions=S.sessions.filter(function(session){ return session.id!==id; });
    if(!['db','cloud'].includes(S.kind) && !Store.saveLocal()){
      S.sessions=previous;
      return false;
    }
    createAutoBackup();
    return true;
  });
}

/* ---------- render ---------- */
function render(){
  var y = window.scrollY;
  var views = {hoy:viewHoy, rutinas:viewRut, ejercicios:viewRut, historial:viewHist, yo:viewProfile, ajustes:viewSet};
  var viewElement=$('#view');
  var openDisclosureKeys=new Set(Array.from(viewElement.querySelectorAll('details[data-preserve-open][open]')).map(function(detail){return detail.dataset.preserveOpen;}));
  document.documentElement.dataset.theme=S.profile.settings.theme==='auto'?'':S.profile.settings.theme;
  document.body.classList.toggle('is-workout-active',S.ready&&S.tab==='hoy'&&S.draft.entries.length>0);
  try {
    syncCollapsedEntries();
    viewElement.innerHTML = S.ready ? (views[S.tab] || viewHoy)() : loadingView();
    viewElement.querySelectorAll('details[data-preserve-open]').forEach(function(detail){
      if(openDisclosureKeys.has(detail.dataset.preserveOpen)) detail.open=true;
    });
  } catch(error){
    console.error('Error al mostrar la interfaz', error);
    var errorDetails=error && (error.stack || error.message) ? error.stack || error.message : String(error);
    viewElement.innerHTML='<section class="card"><p class="sec-title">No se pudo mostrar esta sección</p><p class="small muted">Los datos siguen guardados. Recarga la página o vuelve a Inicio.</p><details class="render-error-details"><summary>Detalles técnicos</summary><pre>' + esc(errorDetails) + '</pre></details><div class="row"><button class="btn" data-act="tab" data-tab="hoy">Volver a Inicio</button></div></section>';
    if(typeof toast==='function') toast('Esta sección tuvo un problema; tus datos siguen guardados');
    return;
  }
  document.querySelectorAll('.tab').forEach(function(b){
    var selected=b.dataset.tab === S.tab;
    if(selected) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#today').textContent = dFmt(iso(new Date()), {weekday:'long', day:'numeric', month:'short'});
  window.scrollTo(0, y);
}
function focusSetControl(ei,ri){
  var control=$('.set-finish[data-ei="'+ei+'"][data-ri="'+ri+'"]');
  if(control) control.focus();
}
function focusNextWorkoutSet(){
  var current=$('.set[data-current-set="true"]');
  if(current){current.focus({preventScroll:true});current.scrollIntoView({block:'center'});return;}
  for(var ei=0;ei<S.draft.entries.length;ei++){
    var entry=S.draft.entries[ei];
    for(var ri=0;ri<entry.rows.length;ri++){
      var row=entry.rows[ri];
      if(!isWorkSet(row)||row.restTriggered) continue;
      var input=$('input[data-f="w"][data-ei="'+ei+'"][data-ri="'+ri+'"]')||$('input[data-f="r"][data-ei="'+ei+'"][data-ri="'+ri+'"]');
      if(input){input.focus({preventScroll:true});input.scrollIntoView({block:'center'});return;}
    }
  }
  var finish=$('#finish');
  if(finish) finish.focus({preventScroll:true});
}
function requestScreenWakeLock(){
  if(!navigator.wakeLock) return Promise.reject(new Error('Este navegador no permite mantener la pantalla activa'));
  return navigator.wakeLock.request('screen').then(function(lock){
    screenWakeLock=lock;
    lock.addEventListener('release',function(){
      if(screenWakeLock!==lock) return;
      screenWakeLock=null;
      if(!S.screenAwake) return;
      if(document.visibilityState==='visible'){
        S.screenAwake=false;
        render();
        toast('El dispositivo liberó el bloqueo de pantalla');
      }
    });
    return lock;
  });
}
function releaseScreenWakeLock(){
  var lock=screenWakeLock;
  screenWakeLock=null;
  if(!lock) return Promise.resolve();
  return lock.release().catch(function(error){
    console.warn('No se pudo liberar el bloqueo de pantalla',error);
    toast('No se pudo liberar el bloqueo de pantalla');
  });
}
function refreshLive(ei){
  var el = $('#live-' + ei); if(el) el.innerHTML = liveHtml(ei);
  var entry=S.draft.entries[ei], card=$('section.card[data-ei="'+ei+'"]');
  if(entry&&card){
    var warning=card.querySelector('.set-validation-warning'), html=setValidationWarningsHtml(entry);
    if(warning&&html) warning.outerHTML=html;
    else if(!warning&&html){var sets=card.querySelector('.sets');if(sets) sets.insertAdjacentHTML('afterend',html);}
    else if(warning&&!html) warning.remove();
  }
  refreshWorkoutOverview();
  var f = $('#finish'); if(f) f.disabled = !workingDone();
  refreshDraftSaveStatus();
}
function refreshWorkoutOverview(){
  var overview=$('.workout-overview');
  if(!overview) return;
  var totals=workoutTotals(), progress=totals.planned?Math.min(100,totals.done/totals.planned*100):0;
  var done=$('#done-count'), planned=$('#planned-count'), volume=$('#workout-volume');
  var bar=$('#workout-progress-bar'), label=$('#workout-progress-label'), track=overview.querySelector('[role="progressbar"]');
  if(done) done.textContent=String(totals.done);
  if(planned) planned.textContent=String(totals.planned);
  if(volume) volume.textContent=volumeText(totals.volume)+' '+weightUnitLabel()+'·reps';
  if(bar) bar.style.width=progress.toFixed(1)+'%';
  if(label) label.textContent=totals.done+' de '+totals.planned+' series';
  if(track){track.setAttribute('aria-valuemax',String(Math.max(totals.planned,totals.done,1)));track.setAttribute('aria-valuenow',String(totals.done));}
}

/* ---------- acciones ---------- */
function ensureExercise(target){
  var id = target.dataset.id;
  if(!id && target.dataset.lib){
    var name = target.dataset.lib;
    var match = catalogExerciseMatch(name);
    var found = Object.keys(S.profile.exercises).filter(function(k){
      var existing = S.profile.exercises[k];
      var existingMatch = catalogExerciseMatch(existing.name);
      return normalizeExerciseAlias(existing.name) === normalizeExerciseAlias(name) ||
        (match && (existing.catalogId === match.id || (existingMatch && existingMatch.id === match.id)));
    })[0];
    if(found){ S.profile.exercises[found].archived = false; id = found; }
    else id = createBase(name);
    Store.saveProfile();
  }
  return id;
}
function createBase(name){
  var normalizedName = normalizeExerciseAlias(name);
  var match = catalogExerciseMatch(name);
  var existing = Object.keys(S.profile.exercises).map(function(id){ return S.profile.exercises[id]; }).filter(function(ex){
    var existingMatch = catalogExerciseMatch(ex.name);
    return normalizeExerciseAlias(ex.name) === normalizedName ||
      (match && (ex.catalogId === match.id || (existingMatch && existingMatch.id === match.id)));
  })[0];
  if(existing){
    existing.archived = false;
    Store.saveProfile();
    return existing.id;
  }
  var id = uid('e_');
  var defaults = catalogExerciseDefaults(name);
  var config = {id:id, name:name, sets:3, min:8, max:12, inc:2.5};
  if(defaults) config = Object.assign(config, defaults, {name:name});
  S.profile.exercises[id] = config;
  Store.saveProfile();
  return id;
}
function pickExercise(target){
  var id = ensureExercise(target);
  S.picker = false; addEntry(id); S.tab = 'hoy'; render();
}
function createExercise(name){
  var id = createBase(name);
  S.picker = false; addEntry(id); render();
}
function startRoutine(id){
  var r = S.profile.routines[id]; if(!r) return;
  var entries = [], skipped = false;
  r.items.forEach(function(it, index){
    if(!exById(it.exId)) return;
    if(exById(it.exId).archived){ skipped = true; return; }
    var cfg = Object.assign({sets:it.sets, warmupSets:Number(it.warmupSets) || 0, min:it.min, max:it.max, inc:it.inc, loadStep:Number(it.loadStep) > 0 ? it.loadStep : exerciseLoadStep(exById(it.exId)), maxProgressIncrease:Number(it.maxProgressIncrease)||0, progressionMode:it.progressionMode==='weight'?'weight':'double', efforts:(it.efforts || []).slice(), unilateral:!!it.unilateral, setPlan:setPlanFor(it)}, warmupSettings(it));
    syncSetPlanConfig(cfg);
    while(cfg.efforts.length < cfg.sets) cfg.efforts.push(cfg.efforts.length ? cfg.efforts[cfg.efforts.length-1] : S.profile.settings.targetRir);
    cfg.efforts = cfg.efforts.slice(0, cfg.sets);
    var p = planFor(Object.assign({}, exById(it.exId), cfg)), rows = planSetRows(cfg,p);
    applyPreviousValues(it.exId,rows,cfg.unilateral,id);
    syncAutoWarmupWeights({rows:rows}, Object.assign({}, exById(it.exId), cfg));
    entries.push({uiId:uid('entry_'), exId:it.exId, baseExId:it.exId, cfg:cfg, routineItemIndex:index, routineCfg:clone(cfg), rows:rows});
  });
  if(!entries.length){ toast(skipped ? 'La rutina solo tiene ejercicios archivados' : 'La rutina no tiene ejercicios'); return; }
  var collapsedEntryIds=entries.map(function(entry){return entry.uiId;});
  S.draft = {date:iso(new Date()), startedAt:Date.now(), routineId:id,
    programId:r.programId && S.profile.programs[r.programId] ? r.programId : null,
    entries:entries, collapsedEntryIds:collapsedEntryIds};
  S.collapsedEntries=new Set(collapsedEntryIds);
  saveDraft();
  S.restEndsAt = null; saveRestEnd();
  S.confirm = null; S.picker = false; S.justSaved = null; S.tab = 'hoy'; render(); window.scrollTo(0, 0);
  if(skipped) toast('Se omitieron los ejercicios archivados de la rutina');
}
function saveRoutine(){
  var r = S.redit, name = r.name.trim();
  if(!name){ toast('Ponle un nombre a la rutina'); return; }
  if(!r.items.length){ toast('Añade al menos un ejercicio'); return; }
  var id = r.id || uid('r_');
  var prev = S.profile.routines[id] || {};
  var previousProgramId=prev.programId, nextProgramId=r.programId && S.profile.programs[r.programId] ? r.programId : null;
  S.profile.routines[id] = {id:id, name:name, demo:prev.demo, programId:r.programId && S.profile.programs[r.programId] ? r.programId : null, items:clone(r.items)};
  if(!prev.demo) delete S.profile.routines[id].demo;
  if(previousProgramId&&previousProgramId!==nextProgramId&&S.profile.programs[previousProgramId]&&Array.isArray(S.profile.programs[previousProgramId].routineOrder)){
    S.profile.programs[previousProgramId].routineOrder=S.profile.programs[previousProgramId].routineOrder.filter(function(routineId){return routineId!==id;});
  }
  if(nextProgramId&&S.profile.programs[nextProgramId]&&Array.isArray(S.profile.programs[nextProgramId].routineOrder)&&S.profile.programs[nextProgramId].routineOrder.indexOf(id)<0){
    S.profile.programs[nextProgramId].routineOrder.push(id);
  }
  S.selectedRoutine = id; S.librarySection = 'rutinas';
  Store.saveProfile(); S.redit = null; render(); window.scrollTo(0, 0);
  toast('Rutina guardada. Se usa en tu próximo entreno.');
}
function saveProgramRoutineOrder(programId){
  var program=S.profile.programs[programId];
  if(!program) return false;
  program.routineOrder=Engine.orderedProgramRoutines(program,routineList()).map(function(routine){return routine.id;});
  Store.saveProfile();return true;
}
function activateProgram(programId){
  var program=S.profile.programs[programId],sequence=Engine.orderedProgramRoutines(program,routineList());
  if(!program||!sequence.length){toast('Añade al menos una rutina antes de activar el programa');return false;}
  program.routineOrder=sequence.map(function(routine){return routine.id;});
  S.profile.activeProgramId=programId;S.profile.activeRoutineId=null;
  Store.saveProfile();S.selectedProgram=programId;S.librarySection='programas';render();
  toast('Programa activo: '+program.name);return true;
}
function activateRoutine(routineId){
  var routine=S.profile.routines[routineId];
  if(!routine){toast('No se encontró la rutina');return false;}
  S.profile.activeRoutineId=routineId;S.profile.activeProgramId=null;
  Store.saveProfile();S.selectedRoutine=routineId;S.librarySection='rutinas';render();
  toast('Rutina activa: '+routine.name);return true;
}
function deactivateTrainingPlan(){
  S.profile.activeProgramId=null;S.profile.activeRoutineId=null;
  Store.saveProfile();render();toast('Plan desactivado');
}
function saveProgram(){
  var program = S.pedit, name = program && program.name.trim();
  if(!name){ toast('Ponle un nombre al programa'); return; }
  var id = program.id || uid('p_');
  S.profile.programs[id] = {id:id, name:name};
  S.pedit = null; S.librarySection = 'programas'; S.selectedProgram = id;
  Store.saveProfile(); render(); toast('Programa guardado');
}
function draftRoutineItems(){
  var routine = S.profile.routines[S.draft.routineId];
  if(!routine) return null;
  var seen = {}, items = [];
  for(var i=0;i<S.draft.entries.length;i++){
    var entry = S.draft.entries[i], ex = exById(entry.exId);
    if(!ex) continue;
    var original = Number.isInteger(entry.routineItemIndex) ? routine.items[entry.routineItemIndex] : null;
    var base = Object.assign({}, ex, entry.cfg || {});
    var item;
    if(original && original.exId === entry.exId && !seen[entry.routineItemIndex]){
      item = clone(original);
      Object.assign(item, entry.cfg || {});
      seen[entry.routineItemIndex] = true;
    } else {
      item = {
        exId:entry.exId, sets:Number(base.sets) || 3, min:Number(base.min) || 8,
        max:Number(base.max) || 12, inc:Number(base.inc) || 2.5,
        loadStep:Number(base.loadStep) > 0 ? Number(base.loadStep) : exerciseLoadStep(ex),
        maxProgressIncrease:Number(base.maxProgressIncrease)||0,
        progressionMode:base.progressionMode==='weight'?'weight':'double',
        unilateral:!!base.unilateral
      };
      if(Number(base.warmupSets) > 0) item.warmupSets = Number(base.warmupSets);
      Object.assign(item, entry.cfg || {});
      item.exId = entry.exId;
    }
    item.setPlan=setPlanFromRows(entry);
    syncSetPlanConfig(item);
    items.push(item);
  }
  return items;
}
function setPlanFromRows(entry){
  var ex=effEx(entry), previous=setPlanFor(ex), byId={};
  previous.forEach(function(slot){byId[slot.id]=slot;});
  var output=[], seen={};
  entry.rows.forEach(function(row,index){
    var type=setType(row), id=row.slotId||('legacy_'+index);
    if(seen[id]) return;
    seen[id]=true;
    var base=byId[id]||setSlot(type,index,ex);
    var matching=entry.rows.filter(function(candidate){return (candidate.slotId||'')===id;});
    var value=Object.assign({},base,{
      id:id,type:type,
      repsMin:Number(row.targetMin)||base.repsMin,
      repsMax:Number(row.targetMax)||base.repsMax,
      targetRir:Number.isFinite(Number(row.targetRir))?Number(row.targetRir):base.targetRir,
      loadPercent:Number(row.loadPercent)||base.loadPercent,
      progression:type!=='warmup'&&countsForProgress(row)
    });
    if(type==='dropset') value.stages=Math.max(2,matching.length);
    if(type==='restpause') value.stages=Math.max(1,Math.min(4,matching.length));
    output.push(value);
  });
  return output;
}
function routineNeedsUpdate(){
  if(!S.draft.routineId) return false;
  var routine = S.profile.routines[S.draft.routineId];
  var desired = draftRoutineItems();
  if(!routine || !desired) return false;
  return JSON.stringify(routine.items) !== JSON.stringify(desired);
}
function routineUpdatePreviewHtml(){
  var routine=S.profile.routines[S.draft.routineId], desired=draftRoutineItems();
  if(!routine||!desired) return '';
  var oldOrder=routine.items.map(function(item){return exName(item.exId);}).join(' → ');
  var newOrder=desired.map(function(item){return exName(item.exId);}).join(' → ');
  var oldByExercise={};
  routine.items.forEach(function(item){oldByExercise[item.exId]=item;});
  var changes=desired.filter(function(item){
    return JSON.stringify(setPlanFor(oldByExercise[item.exId]||{}))!==JSON.stringify(setPlanFor(item))||
      Number(oldByExercise[item.exId]&&oldByExercise[item.exId].inc)!==Number(item.inc);
  });
  return '<div class="routine-update-preview"><p><strong>Orden</strong><span>Antes: '+esc(oldOrder||'Sin ejercicios')+'</span><span>Después: '+esc(newOrder||'Sin ejercicios')+'</span></p>'+
    (changes.length?'<ul>'+changes.map(function(item){
    var before=oldByExercise[item.exId];
    return '<li><strong>'+esc(exName(item.exId))+'</strong><span>Antes: '+esc(before?routineItemPlanSummary(before):'No estaba en la rutina')+'</span><span>Después: '+esc(routineItemPlanSummary(item))+'</span></li>';
  }).join('')+'</ul>':'<p class="small muted">No cambió la secuencia de series; solo se guardará el orden o los ajustes restantes.</p>')+'</div>';
}
function updateRoutineFromDraft(){
  var routine = S.profile.routines[S.draft.routineId];
  var items = draftRoutineItems();
  if(!routine || !items) return false;
  routine.items = items;
  Store.saveProfile();
  return true;
}
function finish(updateRoutine){
  var validationIssues=draftValidationIssues();
  if(validationIssues.length){ toast('Revisa '+validationIssues.join(', ')+'. Peso, reps y esfuerzo deben ser válidos.'); return; }
  if(!workingDone()){ toast('Registra al menos una serie efectiva completa'); return; }
  if(S.finishSaving) return;
  if(updateRoutine === undefined && routineNeedsUpdate()){
    S.confirm = 'finish-routine'; render(); return;
  }
  S.finishSaving = true; render();
  var entries = [], saved = [];
  S.draft.entries.forEach(function(en){
    var ex = effEx(en);
    var sets = rowsToSets(en.rows, ex.unilateral).filter(function(s){ return validWeight(s.w) && validReps(s.r); })
      .map(function(s){
        var set = {w:s.w, r:s.r, rir:s.rir, type:setType(s)};
        if(s.restMs > 0){ set.restMs = Math.round(s.restMs); }
        if(ex.unilateral){ set.side = s.side; set.pair = s.pair; }
        return set;
      });
    if(sets.length){ entries.push({exId:en.exId, sets:sets, unilateral:!!ex.unilateral, cfg:en.cfg || null}); saved.push({exId:en.exId, cfg:en.cfg || null}); }
  });
  var finishedAt = Date.now();
  var session = {
    id:uid('s_'), date:S.draft.date || iso(new Date()), ts:finishedAt,
    startedAt:S.draft.startedAt || finishedAt,
    finishedAt:finishedAt,
    durationMs:Math.max(0, finishedAt - (S.draft.startedAt || finishedAt)),
    entries:entries
  };
  var rt = S.draft.routineId && S.profile.routines[S.draft.routineId];
  if(rt){ session.routineId = rt.id; session.routineName = rt.name; }
  if(S.draft.programId && S.profile.programs[S.draft.programId]) session.programId=S.draft.programId;
  var finishScope=storageScopeGeneration;
  Store.saveSession(session).then(function(){
    if(!isCurrentStorageScope(finishScope)) return;
    S.finishSaving = false;
    if(updateRoutine && !updateRoutineFromDraft()){ toast('No se encontró la rutina para actualizar'); }
    S.sessions=S.sessions.filter(function(item){return item.id!==session.id;}).concat([session]);
    S.justSaved = {session:session, next:saved};
    S.draft = blankDraft(); S.loadingCalc=null; saveDraft(); S.restEndsAt = null; saveRestEnd(); S.confirm = null;
    S.screenAwake=false;
    releaseScreenWakeLock();
    createAutoBackup();
    render(); window.scrollTo(0, 0);
    var summaryHeading=$('[data-workout-summary-heading]');
    if(summaryHeading) summaryHeading.focus({preventScroll:true});
  }).catch(function(){
    if(!isCurrentStorageScope(finishScope)) return;
    S.finishSaving = false;
    render();
    toast('No se guardó el entreno; conserva la pantalla abierta y vuelve a intentarlo');
  });
}
function onClick(ev){
  var t = ev.target.closest('[data-act]'); if(!t) return;
  var act = t.dataset.act, ei = t.dataset.ei !== undefined ? +t.dataset.ei : null, ri = t.dataset.ri !== undefined ? +t.dataset.ri : null;
  var st = S.profile.settings;
  switch(act){
    case 'adjust-set':
      if(adjustWorkoutValue(ei,ri,t.dataset.field,Number(t.dataset.direction)||0,t.dataset.side)){
        saveDraft(); render(); focusSetControl(ei,ri);
      }
      break;
    case 'set-effort':
      var effortEntry=S.draft.entries[ei], effortRow=effortEntry&&effortEntry.rows[ri];
      if(!effortRow) break;
      var effortTarget=t.dataset.side?ensureRowMode(effortRow,true)[t.dataset.side]:effortRow;
      var effortValue=Number(t.dataset.value);
      effortTarget.rir=String(S.profile.settings.mode==='rpe'?10-effortValue:effortValue);
      saveDraft(); render(); focusSetControl(ei,ri);
      break;
    case 'plan-apply-reps':
      var bulkPlanItem=t.dataset.planOwner==='routine'?S.redit&&S.redit.items[+t.dataset.i]:exById(t.dataset.id);
      var bulkEditor=t.closest('.set-plan-editor');
      var minRepsInput=bulkEditor&&bulkEditor.querySelector('[data-plan-bulk-min]');
      var maxRepsInput=bulkEditor&&bulkEditor.querySelector('[data-plan-bulk-max]');
      var minReps=minRepsInput?num(minRepsInput.value):null,maxReps=maxRepsInput?num(maxRepsInput.value):null;
      if(!bulkPlanItem||minReps===null||maxReps===null||!Number.isInteger(minReps)||!Number.isInteger(maxReps)||minReps<1||maxReps>60||maxReps<minReps){
        toast('Indica un rango válido de 1 a 60 repeticiones');break;
      }
      var bulkSlots=setPlanFor(bulkPlanItem),workingSlots=bulkSlots.filter(function(slot){return slot.type!=='warmup';});
      if(!workingSlots.length){toast('Añade una serie de trabajo antes de aplicar el rango');break;}
      workingSlots.forEach(function(slot){slot.repsMin=minReps;slot.repsMax=maxReps;});
      bulkPlanItem.setPlan=bulkSlots;syncSetPlanConfig(bulkPlanItem);
      if(t.dataset.planOwner==='exercise') Store.saveProfile();
      render();toast('Rango aplicado a '+workingSlots.length+' series de trabajo; las aproximaciones y otros ajustes se conservaron');
      break;
    case 'plan-up': case 'plan-down': case 'plan-remove':
      var planOwnerItem=t.dataset.planOwner==='routine'?S.redit&&S.redit.items[+t.dataset.i]:exById(t.dataset.id);
      if(planOwnerItem){
        var editablePlan=setPlanFor(planOwnerItem), slotIndex=+t.dataset.slot;
        if(act==='plan-remove'){
          var removed=editablePlan[slotIndex];
          if(removed&&removed.progression&&editablePlan.filter(function(slot){return slot.progression;}).length<=1){
            toast('Deja al menos una serie seleccionada para guiar la progresión');break;
          }
          editablePlan.splice(slotIndex,1);
        }else{
          var destination=slotIndex+(act==='plan-up'?-1:1);
          if(destination<0||destination>=editablePlan.length) break;
          var moving=editablePlan[slotIndex];
          editablePlan[slotIndex]=editablePlan[destination];editablePlan[destination]=moving;
        }
        planOwnerItem.setPlan=editablePlan;syncSetPlanConfig(planOwnerItem);
        if(t.dataset.planOwner==='exercise') Store.saveProfile();
        render();
      }
      break;
    case 'open-loading-calculator':
      var calculatorEntry=S.draft.entries[ei];
      if(!calculatorEntry) break;
      var calculatorEx=effEx(calculatorEntry), calculatorTools=loadTools();
      var calculatorTool=calculatorTools.filter(function(tool){return tool.id===calculatorEx.loadToolId;})[0]||calculatorTools[0];
      var calculatorRowIndex=calculatorRowIndexForEntry(calculatorEntry);
      S.loadingCalc={exId:calculatorEntry.exId,entryIndex:ei,rowIndex:calculatorRowIndex,toolId:calculatorTool?calculatorTool.id:null,targetKg:calculatorTargetForEntry(calculatorEntry,calculatorRowIndex),result:null,pendingApply:null,open:true};
      render();
      var calculatorClose=$('.loading-sheet-close');
      if(calculatorClose) calculatorClose.focus();
      break;
    case 'close-loading-calculator':
      if(t.classList.contains('loading-sheet-backdrop')&&ev.target!==t) break;
      var closedCalc=S.loadingCalc;
      if(closedCalc) closedCalc.open=false;
      render();
      if(closedCalc&&Number.isInteger(closedCalc.entryIndex)){
        var calculatorTrigger=$('.workout-calculator-trigger[data-ei="'+closedCalc.entryIndex+'"]');
        if(calculatorTrigger) calculatorTrigger.focus();
      }
      break;
    case 'cloud-signin':
      Store.signIn().catch(function(error){ toast('No se pudo iniciar sesión' + (error && error.message ? ': ' + error.message : '')); });
      break;
    case 'cloud-signout':
      Store.signOut();
      break;
    case 'cloud-sync':
      if(S.cloudSyncing) break;
      if(typeof navigator!=='undefined' && navigator.onLine===false){
        toast('No hay conexión a internet; tus datos locales se conservaron');
        break;
      }
      if(!S.ready || S.syncUnavailable || S.kind!=='cloud'){
        if(Store.firebaseUser){
          Store.startFirebase(Store.firebaseUser);
          toast('Comprobando primero los datos de tu cuenta; no se subieron datos locales.');
        }else toast('Inicia sesión y espera a que se carguen los datos antes de sincronizar.');
        break;
      }
      S.cloudSyncing=true; render();
      Promise.resolve().then(function(){ return Store.syncToCloud(); }).then(function(){
        S.cloudSyncing=false;
        if(S.ready) render();
        toast('Sincronización completada');
      }).catch(function(error){
        console.error('No se pudo completar la sincronización',error);
        S.cloudSyncing=false; render();
        toast(error && error.message ? error.message : 'No se pudo completar la sincronización; tus datos locales se conservaron');
      });
      break;
    case 'load-tool-add':
      var loadingTools=S.profile.settings.loadingTools||[];
      if(loadingTools.length>=10){toast('Puedes configurar hasta 10 equipos');break;}
      var newTool={id:uid('tool_'),name:'Equipo cargable '+(loadingTools.length+1),type:'bar',baseWeight:null,plates:[]};
      S.profile.settings.loadingTools=loadingTools.concat([newTool]);
      Store.saveProfile();render();break;
    case 'plate-profile-add':
      var existingPlateProfiles=plateProfiles();
      if(existingPlateProfiles.length>=20){toast('Puedes crear hasta 20 perfiles de discos');break;}
      S.profile.settings.plateProfiles=(S.profile.settings.plateProfiles||[]).concat([{id:uid('plates_'),name:'Discos compartidos '+(existingPlateProfiles.length+1),plates:[]}]);
      Store.saveProfile();render();break;
    case 'plate-profile-remove':
      if(plateProfiles().some(function(profile){return profile.id===t.dataset.id;})){S.confirm='plate-profile:'+t.dataset.id;render();}
      break;
    case 'plate-profile-remove-cancel':
      S.confirm=null;render();break;
    case 'plate-profile-remove-ok':
      var removePlateProfileId=t.dataset.id, removePlateProfile=plateProfiles().filter(function(profile){return profile.id===removePlateProfileId;})[0];
      if(S.confirm!=='plate-profile:'+removePlateProfileId||!removePlateProfile) break;
      (S.profile.settings.loadingTools||[]).forEach(function(tool){
        if(tool&&tool.plateProfileId===removePlateProfileId){
          tool.plates=clone(removePlateProfile.plates);
          delete tool.plateProfileId;
        }
      });
      S.profile.settings.plateProfiles=(S.profile.settings.plateProfiles||[]).filter(function(profile){return !profile||profile.id!==removePlateProfileId;});
      S.loadingCalc=null;S.confirm=null;Store.saveProfile();render();toast('Perfil eliminado; los discos vinculados se conservaron en cada equipo');break;
    case 'load-tool-share':
      var shareTool=(S.profile.settings.loadingTools||[]).filter(function(tool){return tool&&tool.id===t.dataset.id;})[0];
      var shareProfiles=plateProfiles();
      if(!shareTool||shareTool.plateProfileId||!Array.isArray(shareTool.plates)||!shareTool.plates.length){toast('Este equipo no tiene una lista de discos propia para compartir');break;}
      if(shareProfiles.length>=20){toast('Puedes crear hasta 20 perfiles de discos');break;}
      var profileBaseName=(shareTool.name+' · discos').slice(0,50), profileName=profileBaseName, profileSuffix=2;
      while(shareProfiles.some(function(profile){return profile.name.toLocaleLowerCase()===profileName.toLocaleLowerCase();})){
        var suffix=' ('+profileSuffix+')';
        profileName=profileBaseName.slice(0,50-suffix.length)+suffix;profileSuffix++;
      }
      var sharedProfile={id:uid('plates_'),name:profileName,plates:clone(shareTool.plates)};
      S.profile.settings.plateProfiles=(S.profile.settings.plateProfiles||[]).concat([sharedProfile]);
      shareTool.plateProfileId=sharedProfile.id;
      S.loadingCalc=null;Store.saveProfile();render();toast('Perfil creado y vinculado; puedes reutilizarlo en otros equipos');break;
    case 'load-tool-copy':
      var sourceTool=loadToolProfiles().filter(function(tool){return tool.id===t.dataset.id;})[0];
      var configuredTools=S.profile.settings.loadingTools||[];
      if(!sourceTool){toast('No se encontró la configuración para duplicar');break;}
      if(configuredTools.length>=10){toast('Puedes configurar hasta 10 equipos');break;}
      var copiedTool=clone(sourceTool);
      copiedTool.id=uid('tool_');copiedTool.name=(sourceTool.name+' (copia)').slice(0,50);
      S.profile.settings.loadingTools=configuredTools.concat([copiedTool]);
      Store.saveProfile();render();toast(copiedTool.plateProfileId?'Equipo duplicado; usa el mismo perfil de discos':'Equipo duplicado con su propia lista de discos');break;
    case 'load-tool-remove':
      if(loadToolProfiles().some(function(tool){return tool.id===t.dataset.id;})){S.confirm='load-tool:'+t.dataset.id;render();}
      break;
    case 'load-tool-remove-cancel':
      S.confirm=null;render();break;
    case 'load-tool-remove-ok':
      var removeToolId=t.dataset.id;
      if(S.confirm!=='load-tool:'+removeToolId) break;
      S.profile.settings.loadingTools=(S.profile.settings.loadingTools||[]).filter(function(tool){return !tool||tool.id!==removeToolId;});
      Object.keys(S.profile.exercises).forEach(function(id){if(S.profile.exercises[id].loadToolId===removeToolId) delete S.profile.exercises[id].loadToolId;});
      S.loadingCalc=null;S.confirm=null;Store.saveProfile();render();toast('Equipo eliminado; los entrenos no se modificaron');break;
    case 'calculate-loading':
      var calcExercise=exById(t.dataset.id), calcContainer=t.closest('.load-calculator');
      if(!calcExercise||!calcContainer) break;
      var calcTarget=num(calcContainer.querySelector('[data-loading-target]').value);
      if(calcTarget===null||calcTarget<0){toast('Introduce un peso objetivo válido');break;}
      var targetKg=toKg(calcTarget);
      if(targetKg>1000){toast('El objetivo no puede superar 1000 kg');break;}
      var availableTools=loadTools(), selectedTool=availableTools.filter(function(tool){return tool.id===calcExercise.loadToolId;})[0]||availableTools[0];
      if(!selectedTool){toast('Configura primero una barra o máquina');break;}
      var calculation=SobrecargaEngine.calculatePlateLoad(selectedTool,targetKg);
      if(!calculation){toast('Revisa el peso base y los discos configurados');break;}
      calcExercise.loadToolId=selectedTool.id;
      S.loadingCalc={exId:calcExercise.id,entryIndex:S.loadingCalc&&S.loadingCalc.exId===calcExercise.id?S.loadingCalc.entryIndex:null,rowIndex:S.loadingCalc&&S.loadingCalc.exId===calcExercise.id?S.loadingCalc.rowIndex:null,toolId:selectedTool.id,targetKg:targetKg,result:calculation,pendingApply:null,open:!!(S.loadingCalc&&S.loadingCalc.open)};
      Store.saveProfile();render();
      var calculatorResult=$('.loading-sheet .load-result');
      if(calculatorResult) calculatorResult.scrollIntoView({block:'nearest'});
      break;
    case 'loading-target-step':
      if(!S.loadingCalc||!Number.isFinite(Number(t.dataset.weight))) break;
      var stepTool=loadToolProfiles().filter(function(tool){return tool.id===S.loadingCalc.toolId;})[0];
      if(!stepTool) break;
      var targetInput=$('[data-loading-target]'), currentTarget=targetInput?toKg(targetInput.value):S.loadingCalc.targetKg;
      if(currentTarget===null||!Number.isFinite(currentTarget)) currentTarget=0;
      var increment=Number(t.dataset.weight)*(stepTool.type==='bar'?2:1);
      var nextTarget=Math.round((currentTarget+increment)*1000)/1000;
      if(nextTarget>1000){toast('El objetivo no puede superar 1000 kg');break;}
      S.loadingCalc.targetKg=nextTarget;
      S.loadingCalc.result=null;S.loadingCalc.pendingApply=null;render();
      var updatedTarget=$('[data-loading-target]');
      if(updatedTarget){updatedTarget.focus();updatedTarget.select();}
      break;
    case 'prepare-loading-apply':
      var applyCalc=S.loadingCalc, applyChoice=t.dataset.choice;
      var applyTool=applyCalc&&loadToolProfiles().filter(function(tool){return tool.id===applyCalc.toolId;})[0];
      var applyResult=applyCalc&&applyCalc.result&&applyCalc.result[applyChoice];
      var applyEntry=applyCalc&&Number.isInteger(applyCalc.entryIndex)?S.draft.entries[applyCalc.entryIndex]:null;
      var applyRowIndex=applyCalc&&Number.isInteger(applyCalc.rowIndex)?applyCalc.rowIndex:-1;
      if(!applyTool||!applyResult||!applyEntry||applyEntry.exId!==applyCalc.exId||
        !applyEntry.rows[applyRowIndex]||!isWorkSet(applyEntry.rows[applyRowIndex])){
        toast('No se pudo preparar la aplicación; vuelve a calcular y elige una serie normal');break;
      }
      var applyWeight=applyTool.type==='bar'?applyResult.totalKg:applyResult.perArmKg;
      if(!Number.isFinite(applyWeight)||applyWeight<0){toast('La combinación calculada no contiene un peso válido');break;}
      applyCalc.pendingApply={weightKg:applyWeight,rowIndex:applyRowIndex};
      render();break;
    case 'confirm-loading-apply':
      var confirmedCalc=S.loadingCalc, confirmedPending=confirmedCalc&&confirmedCalc.pendingApply;
      var confirmedEntry=confirmedCalc&&Number.isInteger(confirmedCalc.entryIndex)?S.draft.entries[confirmedCalc.entryIndex]:null;
      var confirmedRow=confirmedEntry&&confirmedEntry.rows[confirmedPending&&confirmedPending.rowIndex];
      if(!confirmedPending||!confirmedEntry||confirmedEntry.exId!==confirmedCalc.exId||!confirmedRow||!isWorkSet(confirmedRow)){
        toast('No se pudo aplicar el peso; la serie ya no está disponible');break;
      }
      var confirmedExercise=effEx(confirmedEntry);
      if(confirmedExercise.unilateral){
        var confirmedSides=ensureRowMode(confirmedRow,true);
        confirmedSides.right.w=String(confirmedPending.weightKg);
        confirmedSides.left.w=String(confirmedPending.weightKg);
        confirmedSides.right.weightTouched=true;
        confirmedSides.left.weightTouched=true;
      }else{confirmedRow.w=String(confirmedPending.weightKg);confirmedRow.weightTouched=true;}
      confirmedCalc.targetKg=confirmedPending.weightKg;confirmedCalc.pendingApply=null;
      saveDraft();render();toast('Peso aplicado a la serie '+(confirmedPending.rowIndex+1));break;
    case 'cancel-loading-apply':
      if(S.loadingCalc){S.loadingCalc.pendingApply=null;render();}
      break;
    case 'configure-load-tools':
      S.loadingCalc=null;S.tab='ajustes';S.confirm=null;
      try { localStorage.setItem(TK,S.tab); } catch(e){}
      render();window.scrollTo(0,0);
      if($('#load-tool-settings')) $('#load-tool-settings').scrollIntoView({block:'start'});
      break;
    case 'tab': if(t.dataset.tab!=='hoy'&&S.loadingCalc) S.loadingCalc.open=false; S.tab = t.dataset.tab; if(S.tab==='ajustes') S.settingsSection='home'; if(S.tab === 'ejercicios') S.librarySection = 'ejercicios'; S.confirm = null; try { localStorage.setItem(TK, S.tab); } catch(e){} render(); window.scrollTo(0, 0); if($('#view')) $('#view').focus({preventScroll:true}); break;
    case 'history-reset': S.historyQuery=''; S.historyRange='all'; render(); break;
    case 'profile-section': S.profileSection=t.dataset.section; render(); break;
    case 'settings-section':
      S.settingsSection=t.dataset.section;
      render();
      window.scrollTo(0,0);
      $('#view').focus({preventScroll:true});
      break;
    case 'settings-home':
      S.settingsSection='home';
      render();
      window.scrollTo(0,0);
      $('#view').focus({preventScroll:true});
      break;
    case 'reminder-dismiss':
      try { localStorage.setItem(REMINDER_DISMISSED_KEY,String(t.dataset.session)+':'+iso(new Date())); }
      catch(error){ console.warn('No se pudo guardar el estado del recordatorio',error); }
      render(); break;
    case 'deload-dismiss':
      try { localStorage.setItem(DELOAD_DISMISSED_KEY,iso(new Date())); }
      catch(error){ console.warn('No se pudo guardar el estado de la sugerencia de descarga',error); }
      render(); break;
    case 'profile-open-exercise': S.tab='ejercicios'; S.librarySection='ejercicios'; S.openEx=t.dataset.id; try{localStorage.setItem(TK,S.tab);}catch(e){} render(); window.scrollTo(0,0); break;
    case 'measurement-new': S.measurementForm=true; render(); break;
    case 'measurement-cancel': S.measurementForm=false; render(); break;
    case 'measurement-delete': S.profile.measurements=S.profile.measurements.filter(function(m){return m.id!==t.dataset.id;}); Store.saveProfile(); render(); toast('Medición eliminada'); break;
    case 'measurement-save':
      var measurementDate=$('#measurement-date')&&$('#measurement-date').value;
      var measurementValues={}, measurementValid=true;
      Object.keys(MEASUREMENT_FIELDS).forEach(function(key){var input=$('#measurement-'+key), value=input&&(key==='weight'?toKg(input.value):num(input.value)); if(input&&input.value.trim()!==''){if(value===null||value<0||!Number.isFinite(value)){measurementValid=false;}else measurementValues[key]=value;}});
      var validMeasurementDate=/^\d{4}-\d{2}-\d{2}$/.test(measurementDate||'')&&iso(parseISO(measurementDate))===measurementDate;
      if(!validMeasurementDate){toast('Elige una fecha válida');break;}
      if(!measurementValid){toast('Revisa los valores de las medidas');break;}
      if(!Object.keys(measurementValues).length){toast('Añade al menos una medida');break;}
      S.profile.measurements.push({id:uid('measure'),date:measurementDate,values:measurementValues,notes:$('#measurement-notes')?$('#measurement-notes').value.trim():''});
      S.measurementForm=false; Store.saveProfile(); render(); toast('Medición guardada'); break;
    case 'session-make-routine':
      var sourceSession=S.sessions.find(function(session){ return session.id===t.dataset.id; });
      if(!sourceSession || sourceSession.demo) break;
      var templateItems=routineItemsFromSession(sourceSession,S.profile.exercises);
      if(!templateItems.length){ toast('Este entreno no tiene series normales para crear una rutina'); break; }
      var sourceRoutine=sourceSession.routineId && S.profile.routines[sourceSession.routineId];
      S.redit={
        id:null,
        name:(sourceSession.routineName || 'Entreno '+dFmt(sourceSession.date))+' (copia)',
        items:templateItems,
        pick:false,
        programId:sourceRoutine && S.profile.programs[sourceRoutine.programId] ? sourceRoutine.programId : ''
      };
      S.selectedRoutine=null; S.pedit=null; S.tab='rutinas'; S.librarySection='rutinas'; S.confirm=null;
      render(); window.scrollTo(0,0); break;
    case 'library-open-section': S.tab = 'rutinas'; S.librarySection = t.dataset.section; S.selectedProgram = null; S.selectedRoutine = null; S.confirm = null; try { localStorage.setItem(TK, S.tab); } catch(e){} render(); break;
    case 'library-section': S.librarySection = t.dataset.section; S.libraryQuery=''; S.selectedProgram = null; S.selectedRoutine = null; S.confirm = null; render(); break;
    case 'program-new': S.pedit = {id:null, name:''}; S.selectedProgram = null; render(); break;
    case 'program-edit':
      var programEdit = S.profile.programs[t.dataset.id];
      if(programEdit) S.pedit = {id:programEdit.id, name:programEdit.name};
      render(); break;
    case 'program-save': saveProgram(); break;
    case 'program-cancel': S.pedit = null; render(); break;
    case 'program-open': S.selectedProgram = t.dataset.id; S.librarySection = 'programas'; S.selectedRoutine = null; render(); break;
    case 'program-back': S.selectedProgram = null; render(); break;
    case 'program-activate': activateProgram(t.dataset.id); break;
    case 'program-order-save':
      if(saveProgramRoutineOrder(t.dataset.id)){render();toast('Secuencia del programa guardada');}
      break;
    case 'plan-deactivate': deactivateTrainingPlan(); break;
    case 'program-routine-move':
      if(moveProgramRoutine(t.dataset.program,t.dataset.id,Number(t.dataset.direction))){render();toast('Orden del programa actualizado');}
      break;
    case 'program-del': S.confirm = 'delp:' + t.dataset.id; render(); break;
    case 'program-cancel-delete': S.confirm = null; render(); break;
    case 'program-del-ok':
      Object.keys(S.profile.routines).forEach(function(id){ if(S.profile.routines[id].programId === t.dataset.id) delete S.profile.routines[id].programId; });
      delete S.profile.programs[t.dataset.id];
      if(S.profile.activeProgramId===t.dataset.id) S.profile.activeProgramId=null;
      S.selectedProgram = null; S.confirm = null; Store.saveProfile(); render(); toast('Programa borrado; sus rutinas siguen en la biblioteca'); break;
    case 'rut-detail': S.selectedRoutine = t.dataset.id; render(); window.scrollTo(0,0); break;
    case 'routine-back': S.selectedRoutine = null; render(); window.scrollTo(0,0); break;
    case 'routine-activate': activateRoutine(t.dataset.id); break;
    case 'start': S.picker = true; render(); var q = $('#pk-q'); if(q){ q.focus(); q.scrollIntoView({block:'center'}); } break;
    case 'workout-simple-toggle':
      S.simpleWorkoutMode=!S.simpleWorkoutMode;
      try { localStorage.setItem(WORKOUT_SIMPLE_KEY,S.simpleWorkoutMode?'1':'0'); }
      catch(error){ console.warn('No se pudo guardar la preferencia del modo simple',error); }
      render(); break;
    case 'screen-awake-toggle':
      if(S.screenAwake){
        S.screenAwake=false;
        releaseScreenWakeLock().then(render);
      }else{
        S.screenAwake=true;
        requestScreenWakeLock().then(function(){
          if(!S.screenAwake){releaseScreenWakeLock();return;}
          render();toast('La pantalla permanecerá activa durante el entreno');
        }).catch(function(error){
          S.screenAwake=false;
          render();
          toast(error&&error.message?error.message:'No se pudo mantener la pantalla activa');
        });
      }
      break;
    case 'focus-next-set':
      focusNextWorkoutSet();
      break;
    case 'substitution-cancel': S.pendingSubstitution=null; render(); break;
    case 'substitution-confirm':
      var pendingSubstitution=S.pendingSubstitution;
      var pendingEntry=pendingSubstitution&&S.draft.entries.find(function(entry){return entry.uiId===pendingSubstitution.entryId;});
      if(!pendingEntry || (pendingSubstitution.exerciseId!==(pendingEntry.baseExId||pendingEntry.exId) && exerciseSubstitutions(pendingEntry.baseExId||pendingEntry.exId).indexOf(pendingSubstitution.exerciseId)<0)){
        S.pendingSubstitution=null; toast('No se pudo aplicar ese cambio de ejercicio'); render(); break;
      }
      if(!resetEntryExercise(pendingEntry,pendingSubstitution.exerciseId)){
        S.pendingSubstitution=null; toast('No se encontró el ejercicio alternativo'); render(); break;
      }
      if(S.loadingCalc&&S.loadingCalc.entryIndex===S.draft.entries.indexOf(pendingEntry)) S.loadingCalc=null;
      S.pendingSubstitution=null; saveDraft(); render();
      toast(pendingSubstitution.exerciseId===(pendingEntry.baseExId||pendingEntry.exId)?'Ejercicio original restaurado':'Sustituto aplicado solo a este entreno');
      break;
    case 'picker-close': S.picker = false; if(S.redit) S.redit.pick = false; render(); break;
    case 'pick': pickExercise(t); break;
    case 'create': createExercise(t.dataset.name); break;
    case 'rut-new': S.selectedRoutine = null; S.redit = {id:null, name:'', items:[], pick:false, programId:S.selectedProgram || ''}; S.tab = 'rutinas'; render(); window.scrollTo(0, 0); break;
    case 'rut-edit':
      var rr = S.profile.routines[t.dataset.id];
      var editItems = routineItemsForEdit(rr);
      S.redit = {id:rr.id, name:rr.name, items:editItems, pick:false, programId:rr.programId || ''}; render(); window.scrollTo(0, 0); break;
    case 'rut-duplicate': duplicateRoutine(t.dataset.id); break;
    case 'rut-back':
    case 'rut-cancel': S.redit = null; render(); window.scrollTo(0,0); break;
    case 'rut-save': saveRoutine(); break;
    case 'rut-add': S.redit.pick = true; render(); var q2 = $('#pk-q'); if(q2){ q2.focus(); q2.scrollIntoView({block:'center'}); } break;
    case 'routine-item-toggle':
     if(S.redit){
       var routineDetailItem=t.closest('.routine-editor-item');
       if(routineDetailItem) S.redit.openItemExId=routineDetailItem.open?null:t.dataset.exId;
     }
     break;
    case 'rut-special-add':
      var routineSpecialItem=S.redit&&S.redit.items[+t.dataset.i];
      if(routineSpecialItem){
        routineSpecialItem.specialSets=specialSetTypes(routineSpecialItem);
        if(routineSpecialItem.specialSets.length<10) routineSpecialItem.specialSets.push('backoff');
        render();
      }
      break;
    case 'rut-special-remove':
      var routineSpecialTarget=S.redit&&S.redit.items[+t.dataset.i];
      if(routineSpecialTarget){
        routineSpecialTarget.specialSets=specialSetTypes(routineSpecialTarget);
        routineSpecialTarget.specialSets.splice(+t.dataset.k,1);
        render();
      }
      break;
    case 'ex-special-add':
      var exerciseSpecial=exById(t.dataset.id);
      if(exerciseSpecial){
        exerciseSpecial.specialSets=specialSetTypes(exerciseSpecial);
        if(exerciseSpecial.specialSets.length<10) exerciseSpecial.specialSets.push('backoff');
        Store.saveProfile();render();
      }
      break;
    case 'ex-special-remove':
      var exerciseSpecialTarget=exById(t.dataset.id);
      if(exerciseSpecialTarget){
        exerciseSpecialTarget.specialSets=specialSetTypes(exerciseSpecialTarget);
        exerciseSpecialTarget.specialSets.splice(+t.dataset.k,1);
        Store.saveProfile();render();
      }
      break;
    case 'rpick':
      var pickedRoutineItem=newItem(ensureExercise(t));
      S.redit.items.push(pickedRoutineItem); S.redit.openItemExId=pickedRoutineItem.exId; S.redit.pick=false; render(); break;
    case 'rcreate':
      var createdRoutineItem=newItem(createBase(t.dataset.name));
      S.redit.items.push(createdRoutineItem); S.redit.openItemExId=createdRoutineItem.exId; S.redit.pick=false; render(); break;
    case 'rut-rm-item': S.redit.items.splice(+t.dataset.i, 1); render(); break;
    case 'rut-up': case 'rut-down':
      var ii = +t.dataset.i, jj = act === 'rut-up' ? ii - 1 : ii + 1, its = S.redit.items;
      if(jj >= 0 && jj < its.length){ var tmp = its[ii]; its[ii] = its[jj]; its[jj] = tmp; render(); }
      break;
    case 'rut-start':
      if(S.draft.entries.length && S.confirm !== 'start:' + t.dataset.id){ S.confirm = 'start:' + t.dataset.id; S.tab='hoy'; render(); window.scrollTo(0,0); }
      else startRoutine(t.dataset.id);
      break;
    case 'start-routine-confirm':
      var replaceRoutineId=t.dataset.id;
      S.confirm=null;
      startRoutine(replaceRoutineId);
      break;
    case 'start-routine-cancel':
      S.confirm=null; render();
      break;
    case 'rut-del': S.confirm = 'delr:' + t.dataset.id; render(); break;
    case 'rut-del-ok':
      var deletedRoutine=S.profile.routines[t.dataset.id];
      if(deletedRoutine&&deletedRoutine.programId&&S.profile.programs[deletedRoutine.programId]&&Array.isArray(S.profile.programs[deletedRoutine.programId].routineOrder)){
        S.profile.programs[deletedRoutine.programId].routineOrder=S.profile.programs[deletedRoutine.programId].routineOrder.filter(function(id){return id!==t.dataset.id;});
      }
      if(S.profile.activeRoutineId===t.dataset.id) S.profile.activeRoutineId=null;
      delete S.profile.routines[t.dataset.id]; S.selectedRoutine = null; Store.saveProfile(); S.confirm = null; render(); toast('Rutina borrada'); break;
    case 'move-exercise':
      var moveFrom = ei, moveTo = ei + Number(t.dataset.direction);
      if(!Number.isInteger(moveTo) || moveTo < 0 || moveTo >= S.draft.entries.length) break;
      var movedEntry = S.draft.entries.splice(moveFrom, 1)[0];
      S.draft.entries.splice(moveTo, 0, movedEntry);
      saveDraft(); render(); break;
    case 'toggle-entry':
      var toggledEntry = S.draft.entries[ei];
      if(!toggledEntry) break;
      if(S.collapsedEntries.has(toggledEntry.uiId)) S.collapsedEntries.delete(toggledEntry.uiId);
      else S.collapsedEntries.add(toggledEntry.uiId);
      S.draft.collapsedEntryIds=Array.from(S.collapsedEntries);
      saveDraft();
      render(); break;
    case 'rm-ex':
      var removedEntry = S.draft.entries[ei], entryIndex = ei, draftAtRemoval = S.draft;
      if(!removedEntry) break;
      if(S.loadingCalc&&S.loadingCalc.entryIndex===ei) S.loadingCalc=null;
      var removedEntryRestState=restStateForRows(removedEntry.rows);
      var removedEntryCollapsed=S.collapsedEntries.has(removedEntry.uiId);
      removedEntry.rows.forEach(cancelRestForRow);
      S.collapsedEntries.delete(removedEntry.uiId);
      S.draft.collapsedEntryIds=Array.from(S.collapsedEntries);
      S.draft.entries.splice(ei, 1); saveDraft(); render();
      toast('Ejercicio quitado del entreno', 'Deshacer', function(){
        if(S.draft !== draftAtRemoval || S.draft.entries.indexOf(removedEntry) >= 0) return;
        S.draft.entries.splice(Math.min(entryIndex, S.draft.entries.length), 0, removedEntry);
        if(removedEntryCollapsed) S.collapsedEntries.add(removedEntry.uiId);
        S.draft.collapsedEntryIds=Array.from(S.collapsedEntries);
        restoreRestAfterUndo(removedEntry.rows, removedEntryRestState);
        saveDraft(); render();
      });
      break;
    case 'toggle-cfg': var xid = S.draft.entries[ei].exId; S.openCfg = S.openCfg === xid ? null : xid; render(); break;
    case 'add-set':
      var rows = S.draft.entries[ei].rows, lr = rows[rows.length-1];
      var entryEx = effEx(S.draft.entries[ei]);
      rows.push(nextRow(lr, entryEx.unilateral)); saveDraft(); render(); break;
    case 'fill-previous-load':
      var fillEntry = S.draft.entries[ei], fillExercise = fillEntry && effEx(fillEntry);
      if(!fillEntry || !fillExercise) break;
      if(quickFillPreviousWeight(fillEntry, fillExercise)){ saveDraft(); render(); toast('Se reutilizó el último peso disponible'); }
      else toast('No hay un peso anterior para reutilizar');
      break;
    case 'copy-first-weight':
      var copyEntry=S.draft.entries[ei], copyExercise=copyEntry&&effEx(copyEntry);
      if(!copyEntry||!copyExercise) break;
      var copiedWeights=copyFirstWeightToUntouched(copyEntry,copyExercise.unilateral);
      if(!copiedWeights.sourceAvailable) toast('Ingresa un peso válido en la primera serie');
      else if(!copiedWeights.copied) toast('No hay pesos posteriores sin modificar');
      else{saveDraft();render();toast('Peso copiado a '+copiedWeights.copied+' campo'+(copiedWeights.copied===1?'':'s')+' sin modificar');}
      break;
    case 'finish-set':
      var finishEntry = S.draft.entries[ei], finishExercise = finishEntry && effEx(finishEntry);
      var finishRow = finishEntry && finishEntry.rows[ri];
      if(!finishRow || !finishExercise || !rowComplete(finishRow, finishExercise.unilateral)){
        toast(finishExercise && finishExercise.unilateral
          ? 'Completa peso y repeticiones de ambos lados'
          : 'Completa peso y repeticiones para terminar la serie');
        break;
      }
      if(finishRow.restTriggered) break;
      var finishedAt = Date.now(), previousFinishedRow = ri > 0 && finishEntry.rows[ri-1];
      if(previousFinishedRow && previousFinishedRow.restCompletedAt){
        finishRow.restMs = Math.max(0, finishedAt - previousFinishedRow.restCompletedAt);
      }
      finishRow.restTriggered = true;
      finishRow.restCompletedAt = finishedAt;
      finishRow.restToken = uid('rest_');
      var remainingEntrySets=finishEntry.rows.filter(isWorkSet);
      if(remainingEntrySets.length&&remainingEntrySets.every(function(row){return row.restTriggered;})){
        S.collapsedEntries.add(finishEntry.uiId);
        var nextEntry=S.draft.entries.slice(ei+1).concat(S.draft.entries.slice(0,ei)).filter(function(entry){
          return entry!==finishEntry && entry.rows.some(function(row){return isWorkSet(row)&&!row.restTriggered;});
        })[0];
        if(nextEntry) S.collapsedEntries.delete(nextEntry.uiId);
        S.draft.collapsedEntryIds=Array.from(S.collapsedEntries);
      }
      var finishRestSeconds = restSecondsFor(finishRow);
      if(autoRestEligible(finishRow) && finishRestSeconds > 0){
        startRest(finishRestSeconds, finishRow.restToken);
      }
      saveDraft();
      render();
      focusNextWorkoutSet();
      break;
    case 'undo-finish-set':
      var undoEntry=S.draft.entries[ei], undoRow=undoEntry&&undoEntry.rows[ri];
      if(!undoRow || !undoRow.restTriggered) break;
      cancelRestForRow(undoRow);
      delete undoRow.restTriggered;
      delete undoRow.restCompletedAt;
      delete undoRow.restMs;
      delete undoRow.restToken;
      saveDraft(); render(); focusSetControl(ei,ri); break;
    case 'repeat-set':
      var repeatEntry=S.draft.entries[ei], repeatExercise=repeatEntry&&effEx(repeatEntry);
      if(!repeatEntry||!repeatExercise) break;
      var previousRow=repeatEntry.rows.slice().reverse().find(function(row){
        return setType(row)!=='warmup' && rowComplete(row,repeatExercise.unilateral);
      });
      if(!previousRow){ toast('Completa una serie para poder copiarla'); break; }
      var copiedRow=nextRow(previousRow,repeatExercise.unilateral);
      var targetRow=repeatEntry.rows.find(function(row){
        if(!isWorkSet(row)) return false;
        var sides=repeatExercise.unilateral ? [row.right||{},row.left||{}] : [row];
        return sides.every(function(side){ return [side.w,side.r,side.rir].every(function(value){ return String(value===undefined?'':value).trim()===''; }); });
      });
      if(targetRow){
        copiedRow=targetRow;
        if(repeatExercise.unilateral) ensureRowMode(copiedRow,true);
      }else repeatEntry.rows.push(copiedRow);
      if(repeatExercise.unilateral){
        ['right','left'].forEach(function(side){
          copiedRow[side].w=previousRow[side].w;
          copiedRow[side].r=previousRow[side].r;
          copiedRow[side].rir=previousRow[side].rir;
          copiedRow[side].weightTouched=true;
        });
      }else{
        copiedRow.w=previousRow.w;
        copiedRow.r=previousRow.r;
        copiedRow.rir=previousRow.rir;
        copiedRow.weightTouched=true;
      }
      delete copiedRow.restTriggered; delete copiedRow.restCompletedAt; delete copiedRow.restMs;
      delete copiedRow.restToken;
      saveDraft(); render(); toast('Serie copiada; ajusta reps o esfuerzo si hace falta'); break;
    case 'rm-set':
      var removeFrom = S.draft.entries[ei], removedRow = removeFrom && removeFrom.rows[ri], rowIndex = ri, draftForRow = S.draft;
      if(!removedRow) break;
      var removedSetRestState=restStateForRows([removedRow]);
      cancelRestForRow(removedRow);
      removeFrom.rows.splice(ri, 1); saveDraft(); render();
      toast('Serie quitada del entreno', 'Deshacer', function(){
        if(S.draft !== draftForRow || S.draft.entries.indexOf(removeFrom) < 0 || removeFrom.rows.indexOf(removedRow) >= 0) return;
        removeFrom.rows.splice(Math.min(rowIndex, removeFrom.rows.length), 0, removedRow);
        restoreRestAfterUndo([removedRow], removedSetRestState);
        saveDraft(); render();
      });
      break;
    case 'finish': finish(); break;
    case 'finish-update': finish(true); break;
    case 'finish-keep': finish(false); break;
    case 'finish-cancel': S.confirm = null; render(); break;
    case 'rest-start': startRest(Number(S.profile.settings.restSeconds) || 90); render(); break;
    case 'rest-add':
      if(S.restEndsAt) S.restEndsAt += 30000;
      else { S.restEndsAt = Date.now() + ((Number(S.profile.settings.restSeconds) || 90) + 30) * 1000; S.restOwner=null; }
      saveRestEnd(); updateRestTimer(); render(); break;
    case 'rest-stop': S.restEndsAt = null; S.restOwner=null; saveRestEnd(); render(); break;
    case 'discard': S.confirm = 'discard'; render(); break;
    case 'discard-ok': S.draft = blankDraft(); S.loadingCalc=null; saveDraft(); S.restEndsAt = null; S.restOwner=null; saveRestEnd(); S.confirm = null; render(); break;
    case 'dismiss-saved':
      S.justSaved = null; render();
      var homeStart=$('[data-home-start]');
      if(homeStart) homeStart.focus();
      break;
    case 'exercise-open': S.openEx = t.dataset.id; S.confirm = null; render(); window.scrollTo(0,0); break;
    case 'exercise-back': S.openEx = null; S.confirm = null; render(); window.scrollTo(0,0); break;
    case 'progress-metric': if(['weight','estimated','volume'].includes(t.dataset.metric)){ S.progressMetric=t.dataset.metric; render(); } break;
    case 'archive': S.confirm = 'arch:' + t.dataset.id; render(); break;
    case 'archive-ok': S.profile.exercises[t.dataset.id].archived = true; S.draft.entries = S.draft.entries.filter(function(en){ return en.exId !== t.dataset.id; }); saveDraft(); Store.saveProfile(); S.confirm = null; S.openEx = null; render(); break;
    case 'del-sess': S.confirm = 'sess:' + t.dataset.id; render(); break;
    case 'del-sess-ok':
      var deleteId=t.dataset.id;
      deleteSession(deleteId).then(function(deleted){
        if(!deleted){ render(); return; }
        if(S.sessionEdit && S.sessionEdit.id===deleteId) S.sessionEdit=null;
        if(S.historyDetailId===deleteId) S.historyDetailId=null;
        S.confirm=null; render(); toast('Entreno borrado');
      }).catch(function(error){ console.error('No se pudo borrar el entreno',error); render(); });
      break;
    case 'del-sess-cancel': S.confirm=null; render(); break;
    case 'history-session-open': S.historyDetailId=t.dataset.id; S.confirm=null; render(); window.scrollTo(0,0); break;
    case 'history-detail-back': S.historyDetailId=null; S.confirm=null; render(); window.scrollTo(0,0); break;
    case 'session-edit':
      var editSession = S.sessions.find(function(s){ return s.id === t.dataset.id; });
      if(editSession){
        var editDuration = Math.max(0, Math.floor((Number(editSession.durationMs) || 0) / 60000));
        var editableSession=prepareSessionForEdit(editSession);
        S.sessionEdit = {id:editSession.id, session:editableSession, date:editSession.date, hours:String(Math.floor(editDuration / 60)), minutes:String(editDuration % 60), saving:false, addPicker:false, confirmEntry:null, collapsedEntries:new Set()};
        S.historyDetailId=editSession.id; S.confirm = null; render(); window.scrollTo(0,0);
      }
      break;
    case 'session-toggle-entry':
      if(S.sessionEdit){
        var toggleEntry=S.sessionEdit.session.entries[+t.dataset.entry];
        if(toggleEntry){
          if(S.sessionEdit.collapsedEntries.has(toggleEntry)) S.sessionEdit.collapsedEntries.delete(toggleEntry);
          else S.sessionEdit.collapsedEntries.add(toggleEntry);
          render();
        }
      }
      break;
    case 'session-finish-set':
    case 'session-undo-finish-set':
      if(S.sessionEdit && !S.sessionEdit.saving){
        var finishEditEntry=S.sessionEdit.session.entries[+t.dataset.entry];
        var finishEditSet=finishEditEntry && finishEditEntry.sets[+t.dataset.set];
        var finishEditExercise=finishEditEntry && S.profile.exercises[finishEditEntry.exId];
        if(finishEditSet){
          var markDone=act==='session-finish-set';
          if((markDone && sessionEditSetCanFinish(finishEditEntry,finishEditSet,finishEditExercise)) || !markDone){
            setSessionEditDone(finishEditEntry,finishEditSet,markDone,finishEditExercise);
            render();
          }
        }
      }
      break;
    case 'session-edit-save': saveSessionEdit(); break;
    case 'session-edit-cancel': S.sessionEdit = null; render(); window.scrollTo(0,0); break;
    case 'session-conflict-reload':
      if(S.sessionEdit && S.sessionEdit.conflict){
        var remote=S.sessionEdit.conflict.remoteSession || S.sessions.find(function(s){ return s.id===S.sessionEdit.id; });
        if(!remote){ toast('El entrenamiento ya no existe en la nube'); S.sessionEdit=null; render(); break; }
        var remoteDuration=Math.max(0,Math.floor((Number(remote.durationMs)||0)/60000));
        S.sessionEdit.session=prepareSessionForEdit(remote); S.sessionEdit.date=remote.date; S.sessionEdit.hours=String(Math.floor(remoteDuration/60)); S.sessionEdit.minutes=String(remoteDuration%60); S.sessionEdit.collapsedEntries=new Set(); S.sessionEdit.conflict=null; S.sessionEdit.overwrite=false; render();
      }
      break;
    case 'session-conflict-overwrite': if(S.sessionEdit){ S.sessionEdit.overwrite=true; S.sessionEdit.conflict=null; saveSessionEdit(); } break;
    case 'session-move-exercise': if(S.sessionEdit){
      var sessionMoveFrom=+t.dataset.entry, sessionMoveTo=sessionMoveFrom+Number(t.dataset.direction), sessionEntries=S.sessionEdit.session.entries;
      if(sessionMoveTo>=0 && sessionMoveTo<sessionEntries.length){
        var sessionMoved=sessionEntries.splice(sessionMoveFrom,1)[0]; sessionEntries.splice(sessionMoveTo,0,sessionMoved); render();
      }
    } break;
    case 'session-add-exercise-picker': if(S.sessionEdit){ S.sessionEdit.addPicker=true; render(); } break;
    case 'session-add-exercise-cancel': if(S.sessionEdit){ S.sessionEdit.addPicker=false; render(); } break;
    case 'session-remove-exercise': if(S.sessionEdit){ S.sessionEdit.confirmEntry=+t.dataset.entry; render(); } break;
    case 'session-remove-exercise-cancel': if(S.sessionEdit){ S.sessionEdit.confirmEntry=null; render(); } break;
    case 'session-remove-exercise-ok': if(S.sessionEdit){ S.sessionEdit.session.entries.splice(+t.dataset.entry,1); S.sessionEdit.confirmEntry=null; render(); } break;
    case 'session-add-set': if(S.sessionEdit){
      var addEntry=S.sessionEdit.session.entries[+t.dataset.entry];
      if(addEntry){
        var exerciseForEntry=S.profile.exercises[addEntry.exId];
        if(exerciseForEntry && exerciseForEntry.unilateral){
          var pairIndex=addEntry.sets.reduce(function(max,set){return Math.max(max,Number.isFinite(set.pair)?set.pair+1:0);},0);
          addEntry.sets.push({w:null,r:null,rir:null,type:'normal',pair:pairIndex,side:'left',editorDone:false});
          addEntry.sets.push({w:null,r:null,rir:null,type:'normal',pair:pairIndex,side:'right',editorDone:false});
        }else addEntry.sets.push({w:null,r:null,rir:null,type:'normal',editorDone:false});
        render();
      }
    } break;
    case 'session-remove-set': if(S.sessionEdit){
      var removeEntry=S.sessionEdit.session.entries[+t.dataset.entry]; if(removeEntry){
        var removedPair=removeEntry.sets[+t.dataset.set]&&removeEntry.sets[+t.dataset.set].pair;
        removeEntry.sets.splice(+t.dataset.set,1);
        if(removedPair!==undefined) removeEntry.sets=removeEntry.sets.filter(function(set){return set.pair!==removedPair;});
        render();
      }
    } break;
    case 'set-mode': st.mode = t.dataset.mode; Store.saveProfile(); render(); break;
    case 'tr-minus': st.targetRir = Math.max(0, st.targetRir - 1); Store.saveProfile(); render(); break;
    case 'tr-plus': st.targetRir = Math.min(4, st.targetRir + 1); Store.saveProfile(); render(); break;
    case 'goal-new': S.goalNew=true; render(); break;
    case 'goal-cancel': S.goalNew=false; render(); break;
    case 'goal-save':
      var goalName=$('#goal-name')&&$('#goal-name').value.trim(), goalTargetInput=$('#goal-target')?num($('#goal-target').value):null;
      var goalTarget=goalTargetInput===null?null:($('#goal-type')&&$('#goal-type').value==='exercise-weight'?toKg(goalTargetInput):goalTargetInput);
      if(!goalName || !(goalTarget>0)){ toast('Completa el nombre y una meta válida'); break; }
      var goalType=$('#goal-type').value, exerciseId=$('#goal-exercise')?$('#goal-exercise').value:'';
      if(!['exercise-weight','sessions','weekly','custom'].includes(goalType)){ toast('Elige un tipo de objetivo válido'); break; }
      if(goalType==='exercise-weight' && !exerciseId){ toast('Selecciona un ejercicio para este objetivo'); break; }
      var goalUnit=goalType==='exercise-weight'?weightUnitLabel():(goalType==='sessions'?'entrenos':(goalType==='weekly'?'entrenos/7 días':($('#goal-unit').value.trim())));
      if(goalType==='custom' && !goalUnit){ toast('Indica la unidad de tu objetivo personalizado'); break; }
      var currentGoalValue=goalType==='custom'?num($('#goal-current').value):0;
      if(goalType==='custom' && (currentGoalValue===null || currentGoalValue<0)){ toast('Indica un progreso actual válido (0 o más)'); break; }
      var records=goalType==='exercise-weight' && personalRecords(exById(exerciseId)||{});
      var goal={id:uid('goal'),name:goalName,type:goalType,target:goalTarget,start:records&&records.weight?Number(records.weight.value):0,current:currentGoalValue===null?0:currentGoalValue,unit:goalUnit,exerciseId:goalType==='exercise-weight'?exerciseId:null};
      S.profile.goals=S.profile.goals||{}; S.profile.goals[goal.id]=goal; S.goalNew=false; Store.saveProfile(); render(); toast('Objetivo añadido'); break;
    case 'goal-update':
      var currentGoal=S.profile.goals[t.dataset.id], currentGoalInput=$('[data-goal-current="'+t.dataset.id+'"]');
      var updatedGoalValue=currentGoalInput?num(currentGoalInput.value):null;
      if(!currentGoal || currentGoal.type!=='custom') break;
      if(updatedGoalValue===null || updatedGoalValue<0){ toast('Indica un progreso actual válido (0 o más)'); break; }
      currentGoal.current=updatedGoalValue; Store.saveProfile(); render(); toast('Progreso del objetivo actualizado'); break;
    case 'goal-delete': delete S.profile.goals[t.dataset.id]; Store.saveProfile(); render(); toast('Objetivo eliminado'); break;
    case 'demo-load': loadDemo(); break;
    case 'demo-clear': clearDemo(); break;
    case 'wipe': S.confirm = 'wipe'; render(); break;
    case 'wipe-ok':
      var ids = S.sessions.map(function(s){ return s.id; });
      var wipeScope=storageScopeGeneration;
      Store.deleteSessions(ids).then(function(){
        if(!isCurrentStorageScope(wipeScope)) return false;
        S.sessions = []; S.profile.exercises = {}; S.profile.routines = {}; S.profile.programs = {}; S.profile.activeProgramId = null; S.profile.activeRoutineId = null; S.profile.goals = {}; S.profile.recoveryRatings = {}; S.redit = null; S.pedit = null; S.draft = blankDraft(); saveDraft();
        S.restEndsAt = null; saveRestEnd();
        return Store.saveProfileNow();
      }).then(function(){
        if(!isCurrentStorageScope(wipeScope)) return;
        S.confirm = null; S.justSaved = null; render(); toast('Datos borrados');
      }).catch(function(error){
        if(!isCurrentStorageScope(wipeScope)) return;
        console.error('No se pudieron borrar todos los datos',error);
        S.confirm=null; render(); toast('No se pudo completar el borrado de datos');
      });
      break;
    case 'auto-restore': restoreAutoBackup(); break;
    case 'export': downloadBackup(); break;
    case 'import': $('#backup-file').click(); break;
    case 'export-csv': downloadSessionsCsv(S.csvExportFormat,S.csvExportUnit||currentWeightUnit()); break;
    case 'import-csv': $('#csv-file').click(); break;
    case 'import-routine': $('#routine-file').click(); break;
    case 'rut-export':
      var sharedRoutine=S.profile.routines[t.dataset.id]; if(sharedRoutine) exportRoutine(sharedRoutine); break;
    case 'import-confirm': restoreBackup(); break;
    case 'import-cancel': S.pendingImport = null; render(); break;
    case 'csv-import-confirm': commitCsvImport(); break;
    case 'csv-import-cancel': S.pendingCsvImport=null; render(); break;
  }
}
function onInput(ev){
  var t = ev.target;
  if(t.dataset.librarySearch!==undefined){
    S.libraryQuery=t.value;
    var cursor=t.selectionStart;
    render();
    var search=$('[data-library-search]');
    if(search){search.focus({preventScroll:true});search.setSelectionRange(cursor,cursor);}
    return;
  }
  if(t.dataset.plateProfile!==undefined){
    var inputProfile=plateProfiles().filter(function(profile){return profile.id===t.dataset.id;})[0];
    if(!inputProfile) return;
    if(t.dataset.plateProfile==='name'){
      var typedName=t.value.trim(),duplicateName=plateProfiles().some(function(profile){return profile.id!==inputProfile.id&&profile.name.toLocaleLowerCase()===typedName.toLocaleLowerCase();});
      if(typedName&&typedName.length<=50&&!duplicateName){inputProfile.name=typedName;Store.saveProfile();}
    }else if(t.dataset.plateProfile==='plates'){
      var typedPlates=parsePlateWeights(t.value);
      if(typedPlates!==null){inputProfile.plates=typedPlates;Store.saveProfile();}
    }
    return;
  }
  if(t.dataset.loadTool!==undefined){
    var inputTool=(S.profile.settings.loadingTools||[]).filter(function(tool){return tool&&tool.id===t.dataset.id;})[0];
    if(!inputTool) return;
    if(t.dataset.loadTool==='name'){
      var inputName=t.value.trim();
      if(inputName&&inputName.length<=50){inputTool.name=inputName;Store.saveProfile();}
    }else if(t.dataset.loadTool==='category'){
      var inputCategory=t.value.trim();
      if(inputCategory.length<=40){inputTool.category=inputCategory;Store.saveProfile();}
    }else if(t.dataset.loadTool==='baseWeight'){
      var inputBaseWeight=t.value.trim()===''?null:toKg(t.value);
      if((inputBaseWeight===null&&t.value.trim()!=='')||(inputBaseWeight!==null&&(inputBaseWeight<0||inputBaseWeight>1000))) return;
      inputTool.baseWeight=inputBaseWeight;Store.saveProfile();
    }else if(t.dataset.loadTool==='plates'){
      var inputPlates=parsePlateWeights(t.value);
      if(inputPlates!==null){inputTool.plates=inputPlates;Store.saveProfile();}
    }
    return;
  }
  if(t.dataset.historySearch!==undefined){
    S.historyQuery=t.value;
    refreshHistoryResults();
    return;
  }
  if(t.dataset.sessionMeta){
    if(!S.sessionEdit || S.sessionEdit.saving) return;
    S.sessionEdit[t.dataset.sessionMeta] = t.value;
    return;
  }
  if(t.dataset.sessionEdit){
    var edit = S.sessionEdit;
    if(!edit || edit.saving) return;
    var entry = edit.session.entries[+t.dataset.entry], set = entry && entry.sets[+t.dataset.set];
    if(!set) return;
    if(t.dataset.sessionEdit === 'weight') set.w = t.value.trim()===''?null:toKg(t.value);
    if(t.dataset.sessionEdit === 'reps') set.r = num(t.value);
    if(t.dataset.sessionEdit === 'effort'){
      var value = t.value.trim() === '' ? null : num(t.value);
      set.rir = value === null ? null : (S.profile.settings.mode === 'rpe' ? 10 - value : value);
    }
    if(t.dataset.sessionEdit === 'rest'){ set.restMs = t.value.trim() === '' ? undefined : Math.max(0, Number(t.value))*1000; }
    setSessionEditDone(entry,set,false,S.profile.exercises[entry.exId]);
    updateSessionEditFinishControls(+t.dataset.entry,+t.dataset.set);
    return;
  }
  if(t.id === 'pk-q'){ $('#pk-list').innerHTML = pickerList(t.value, S.redit && S.redit.pick ? 'routine' : 'day'); return; }
  if(t.dataset.rf === 'name' && S.redit){ S.redit.name = t.value; return; }
  if(t.dataset.pf === 'name' && S.pedit){ S.pedit.name = t.value; return; }
  var f = t.dataset.f; if(!f) return;
  var ei = +t.dataset.ei, ri = +t.dataset.ri;
  var row = S.draft.entries[ei] && S.draft.entries[ei].rows[ri]; if(!row) return;
  var target = t.dataset.side ? (ensureRowMode(row, true)[t.dataset.side]) : row;
  if(f === 'w'){
    var kilograms=t.value.trim()===''?null:toKg(t.value);
    target.w=kilograms===null?'':String(kilograms);
    target.weightTouched=true;
  }
  else if(f === 'r') target.r = t.value;
  else if(f === 'e'){
    var v = num(t.value);
    target.rir = (t.value.trim() === '' || v === null) ? '' : String(S.profile.settings.mode === 'rpe' ? 10 - v : v);
  }
  var entry = S.draft.entries[ei], exercise = effEx(entry);
  if(f === 'w' && countsForProgress(row)) refreshAutoWarmupInputs(ei, entry, exercise);
  var finishControl = $('.set-finish[data-ei="' + ei + '"][data-ri="' + ri + '"]');
  if(finishControl){
    if(row.restTriggered){
      if(finishControl.dataset.act !== 'undo-finish-set'){
        finishControl.outerHTML = '<button class="set-finish set-finish-done" data-act="undo-finish-set" data-ei="' + ei + '" data-ri="' + ri + '" aria-label="Deshacer fin de la serie ' + (ri+1) + '"><span aria-hidden="true">✓</span> Hecha · deshacer</button>';
      }
    }else if(finishControl.tagName === 'BUTTON'){
      finishControl.disabled = !rowComplete(row, exercise.unilateral);
    }else{
      var finishButton = document.createElement('button');
      finishButton.className = 'btn ghost sm set-finish';
      finishButton.dataset.act = 'finish-set';
      finishButton.dataset.ei = String(ei);
      finishButton.dataset.ri = String(ri);
      finishButton.disabled = !rowComplete(row, exercise.unilateral);
      finishButton.textContent = 'Terminar serie';
      finishControl.replaceWith(finishButton);
    }
  }
  var progress = $('.workout-progress', $('section.card[data-ei="' + ei + '"]'));
  if(progress) progress.textContent = completedWorkSets(entry, exercise) + '/' + Math.max(1, Number(exercise.sets) || 1) + ' series';
  saveDraft(); refreshLive(ei); refreshEntryComparison(ei,ri);
}
function onChange(ev){
  var t = ev.target;
  if(t.dataset.csvImportFormat!==undefined){
    if(!['sobrecarga','lyfta'].includes(t.value)){render();return;}
    S.csvImportFormat=t.value;S.pendingCsvImport=null;updateCsvImportProgress(null);render();return;
  }
  if(t.dataset.csvExportFormat!==undefined){
    if(!['sobrecarga','lyfta'].includes(t.value)){render();return;}
    S.csvExportFormat=t.value;render();return;
  }
  if(t.dataset.csvImportUnit!==undefined){
    if(!['kg','lb'].includes(t.value)){render();return;}
    S.csvImportUnit=t.value;S.pendingCsvImport=null;render();return;
  }
  if(t.dataset.csvExportUnit!==undefined){
    if(!['kg','lb'].includes(t.value)){render();return;}
    S.csvExportUnit=t.value;render();return;
  }
  if(t.dataset.planAdd!==undefined){
    var addItem=t.dataset.planOwner==='routine'?S.redit&&S.redit.items[+t.dataset.i]:exById(t.dataset.id);
    if(!addItem||!WORK_SET_TYPES.concat(['warmup']).includes(t.value)){render();return;}
    var addSlots=setPlanFor(addItem);
    if(addSlots.length>=30){toast('La secuencia puede tener hasta 30 series');render();return;}
    addSlots.push(setSlot(t.value,addSlots.length,addItem));
    addItem.setPlan=addSlots;syncSetPlanConfig(addItem);
    if(t.dataset.planOwner==='exercise') Store.saveProfile();
    render();return;
  }
  if(t.dataset.planField){
    var planItem=t.dataset.planOwner==='routine'?S.redit&&S.redit.items[+t.dataset.i]:exById(t.dataset.id);
    var planSlots=planItem&&setPlanFor(planItem), planSlot=planSlots&&planSlots[+t.dataset.slot];
    if(!planItem||!planSlot){render();return;}
    var field=t.dataset.planField;
    var restorePlanField=function(){
      var value=field==='targetRir'&&S.profile.settings.mode==='rpe'
        ? 10-planSlot.targetRir
        : planSlot[field];
      t.value=String(value).replace('.',',');
    };
    if(field==='type'){
      if(!WORK_SET_TYPES.concat(['warmup']).includes(t.value)){render();return;}
      if(planSlot.progression&&!['normal','topset'].includes(t.value)&&
        planSlots.filter(function(slot){return slot.progression;}).length<=1){
        toast('Deja al menos una serie seleccionada para guiar la progresión');render();return;
      }
      var converted=setSlot(t.value,+t.dataset.slot,planItem);converted.id=planSlot.id;
      converted.repsMin=planSlot.repsMin;converted.repsMax=planSlot.repsMax;
      converted.targetRir=planSlot.targetRir;converted.loadPercent=planSlot.loadPercent;
      if(t.value==='normal'||t.value==='topset') converted.progression=true;
      planSlots[+t.dataset.slot]=converted;
    }else if(field==='progression'){
      var currentProgressionCount=planSlots.filter(function(slot){return slot.progression;}).length;
      if(!t.checked&&planSlot.progression&&currentProgressionCount<=1){
        toast('Deja al menos una serie seleccionada para guiar la progresión');render();return;
      }
      planSlot.progression=t.checked;
    }else{
      var value=num(t.value);
      if(value===null){toast('Introduce un valor válido para la serie');restorePlanField();return;}
      if(field==='targetRir'){
        value=S.profile.settings.mode==='rpe'?10-value:value;
        if(value<0||value>6){toast('El esfuerzo objetivo debe estar entre RIR 0 y 6');restorePlanField();return;}
        planSlot.targetRir=value;
      }else if(field==='repsMin'||field==='repsMax'){
        value=Math.round(value);
        if(value<1||value>60){toast('Las repeticiones deben estar entre 1 y 60');restorePlanField();return;}
        planSlot[field]=value;
        if(planSlot.repsMin>planSlot.repsMax){
          if(field==='repsMin') planSlot.repsMax=value;
          else planSlot.repsMin=value;
        }
      }else if(field==='loadPercent'){
        if(value<1||value>200){toast('La carga relativa debe estar entre 1 % y 200 %');restorePlanField();return;}
        planSlot.loadPercent=value;
      }else if(field==='stages'){
        value=Math.round(value);
        var limits=planSlot.type==='dropset'?[2,6]:[1,4];
        if(value<limits[0]||value>limits[1]){toast('El número de tramos está fuera del rango permitido');restorePlanField();return;}
        planSlot.stages=value;
      }else if(field==='reductionPercent'){
        if(value<1||value>50){toast('La reducción por tramo debe estar entre 1 % y 50 %');restorePlanField();return;}
        planSlot.reductionPercent=value;
      }
    }
    planItem.setPlan=planSlots;syncSetPlanConfig(planItem);
    if(t.dataset.planOwner==='exercise') Store.saveProfile();
    if(field==='repsMin'||field==='repsMax'){
      var slotEditor=t.closest('.set-plan-slot');
      var companionField=field==='repsMin'?'repsMax':'repsMin';
      var companionInput=slotEditor&&slotEditor.querySelector('[data-plan-field="'+companionField+'"]');
      if(companionInput)companionInput.value=String(planSlot[companionField]);
    }
    if(field==='type'||field==='progression')render();
    else restorePlanField();
    return;
  }
  if(t.dataset.sessionRoutineLink!==undefined){
    var editedSession=S.sessionEdit&&S.sessionEdit.session;
    if(!editedSession||!linkSessionRoutine(editedSession,t.value,routineList())){
      toast('No se pudo asociar la rutina seleccionada');render();return;
    }
    render();return;
  }
  if(t.dataset.activePlan!==undefined){
    if(!t.value){deactivateTrainingPlan();return;}
    var separator=t.value.indexOf(':'),kind=t.value.slice(0,separator),id=t.value.slice(separator+1);
    if(separator<0||!id){toast('Elige un programa o rutina válido');render();return;}
    if(kind==='program'){activateProgram(id);return;}
    if(kind==='routine'){activateRoutine(id);return;}
    toast('Elige un programa o rutina válido');render();return;
  }
  if(t.dataset.plateProfile!==undefined){
    var changedProfile=plateProfiles().filter(function(profile){return profile.id===t.dataset.id;})[0];
    if(!changedProfile) return;
    if(t.dataset.plateProfile==='name'){
      var profileName=t.value.trim(), duplicateProfile=plateProfiles().some(function(profile){return profile.id!==changedProfile.id&&profile.name.toLocaleLowerCase()===profileName.toLocaleLowerCase();});
      if(!profileName||profileName.length>50||duplicateProfile){
        toast(duplicateProfile?'El nombre ya pertenece a otro perfil':'Escribe un nombre de hasta 50 caracteres');
        t.value=changedProfile.name;return;
      }
      changedProfile.name=profileName;
    }else if(t.dataset.plateProfile==='plates'){
      var profilePlates=parsePlateWeights(t.value);
      if(profilePlates===null){
        toast('Revisa los discos: usa hasta 30 pesos positivos separados por punto y coma');
        t.value=changedProfile.plates.map(weightInput).join('; ');return;
      }
      changedProfile.plates=profilePlates;
    }else return;
    S.loadingCalc=null;Store.saveProfile();return;
  }
  if(t.dataset.loadingRow!==undefined){
    var rowCalc=S.loadingCalc, rowEntry=rowCalc&&Number.isInteger(rowCalc.entryIndex)?S.draft.entries[rowCalc.entryIndex]:null;
    var selectedRowIndex=Number(t.value), selectedRow=rowEntry&&rowEntry.rows[selectedRowIndex];
    if(!rowCalc||!rowEntry||!Number.isInteger(selectedRowIndex)||!selectedRow||!isWorkSet(selectedRow)){
      toast('Elige una serie normal válida');render();return;
    }
    rowCalc.rowIndex=selectedRowIndex;
    rowCalc.targetKg=calculatorTargetForEntry(rowEntry,selectedRowIndex);
    rowCalc.result=null;rowCalc.pendingApply=null;render();return;
  }
  if(t.dataset.loadTool!==undefined){
    var tool=S.profile.settings.loadingTools&&S.profile.settings.loadingTools.filter(function(item){return item.id===t.dataset.id;})[0];
    if(!tool){render();return;}
    if(t.dataset.loadTool==='name'){
      var toolName=t.value.trim();
      if(!toolName||toolName.length>50){toast('Escribe un nombre de hasta 50 caracteres');render();return;}
      tool.name=toolName;
    }else if(t.dataset.loadTool==='category'){
      var toolCategory=t.value.trim();
      if(toolCategory.length>40){toast('La categoría debe tener hasta 40 caracteres');render();return;}
      tool.category=toolCategory;
    }else if(t.dataset.loadTool==='type'){
      if(!['bar','independent'].includes(t.value)){render();return;}
      tool.type=t.value;S.loadingCalc=null;
    }else if(t.dataset.loadTool==='plateProfile'){
      if(t.value&&!plateProfiles().some(function(profile){return profile.id===t.value;})){toast('Elige un perfil de discos válido');render();return;}
      if(t.value) tool.plateProfileId=t.value;
      else if(tool.plateProfileId){
        var oldProfile=plateProfiles().filter(function(profile){return profile.id===tool.plateProfileId;})[0];
        if(oldProfile) tool.plates=clone(oldProfile.plates);
        delete tool.plateProfileId;
      }
      S.loadingCalc=null;
    }else if(t.dataset.loadTool==='baseWeight'){
      var baseWeight=toKg(t.value);
      if(baseWeight===null||baseWeight<0||baseWeight>1000){toast('El peso base debe estar entre 0 y 1000 '+weightUnitLabel());render();return;}
      tool.baseWeight=baseWeight;
    }else if(t.dataset.loadTool==='plates'){
      var parsedPlates=parsePlateWeights(t.value);
      if(parsedPlates===null){
        toast('Revisa los discos: usa hasta 30 pesos positivos separados por punto y coma');render();return;
      }
      tool.plates=parsedPlates;
    }else{render();return;}
    Store.saveProfile();
    if(['name','category','baseWeight','plates'].includes(t.dataset.loadTool)){
      var toolCard=t.closest('.load-tool-card'), toolTitle=toolCard&&toolCard.querySelector('h3');
      var toolStatus=toolCard&&toolCard.querySelector('[data-load-tool-status]');
      if(toolTitle) toolTitle.textContent=tool.name;
      if(toolStatus){
        toolStatus.textContent=loadToolStatusMessage(tool);
        toolStatus.hidden=!toolStatus.textContent;
      }
      return;
    }
    S.loadingCalc=null;render();return;
  }
  if(t.dataset.cfg==='loadToolId'){
    var selectedForExercise=exById(t.dataset.id), selectedToolExists=loadTools().some(function(tool){return tool.id===t.value;});
    if(!selectedForExercise||!selectedToolExists){render();return;}
    selectedForExercise.loadToolId=t.value;
    if(S.loadingCalc&&S.loadingCalc.exId===selectedForExercise.id){
      S.loadingCalc.toolId=t.value;S.loadingCalc.result=null;S.loadingCalc.pendingApply=null;
    }else S.loadingCalc=null;
    Store.saveProfile();render();return;
  }
  if(t.dataset.workoutSubstitution!==undefined){
    var substitutionEntry=S.draft.entries[+t.dataset.ei], selectedExercise=t.value;
    if(!substitutionEntry) return;
    var originalId=substitutionEntry.baseExId||substitutionEntry.exId;
    if(selectedExercise!==originalId && exerciseSubstitutions(originalId).indexOf(selectedExercise)<0){ render(); return; }
    if(selectedExercise===substitutionEntry.exId) return;
    if(substitutionNeedsConfirmation(substitutionEntry,selectedExercise)){
      S.pendingSubstitution={entryId:substitutionEntry.uiId,exerciseId:selectedExercise};
      render(); return;
    }
    if(!resetEntryExercise(substitutionEntry,selectedExercise)){ render(); return; }
    saveDraft(); render(); toast(selectedExercise===originalId?'Ejercicio original restaurado':'Sustituto aplicado solo a este entreno'); return;
  }
  if(t.dataset.substitutionFilter!==undefined){
    var filterKind=t.dataset.kind, filterId=t.dataset.id, filterKey=t.dataset.substitutionFilter;
    if(!['editor','workout'].includes(filterKind)||!filterId||!['equipment','muscle'].includes(filterKey)){render();return;}
    if(filterKey==='equipment'&&t.value!==''&&!Object.prototype.hasOwnProperty.call(EQUIPMENT_TYPES,t.value)){render();return;}
    if(filterKey==='muscle'&&t.value!==''&&!Object.prototype.hasOwnProperty.call(MUSCLE_GROUPS,t.value)){render();return;}
    var filterStateKey=substitutionFilterKey(filterKind,filterId);
    S.substitutionFilters[filterStateKey]=S.substitutionFilters[filterStateKey]||{equipment:'',muscle:''};
    S.substitutionFilters[filterStateKey][filterKey]=t.value;
    render(); return;
  }
  if(t.id==='goal-type'){ updateGoalFormFields(); return; }
  if(t.dataset.recoveryGroup!==undefined){
    var recoveryGroup=t.dataset.recoveryGroup;
    if(!Object.prototype.hasOwnProperty.call(MUSCLE_GROUPS,recoveryGroup)||recoveryGroup==='unassigned'||!['','1','2','3'].includes(t.value)){ render(); return; }
    S.profile.recoveryRatings=S.profile.recoveryRatings||{};
    if(t.value==='') delete S.profile.recoveryRatings[recoveryGroup];
    else S.profile.recoveryRatings[recoveryGroup]={level:Number(t.value),date:iso(new Date())};
    Store.saveProfile(); render(); toast(t.value?'Autoevaluación guardada':'Autoevaluación eliminada'); return;
  }
  if(t.dataset.historyRange!==undefined){
    if(['all','7','30','90'].includes(t.value)){ S.historyRange=t.value; refreshHistoryResults(); }
    return;
  }
  if(t.dataset.profileExerciseSort!==undefined){S.exerciseSort=t.value;render();return;}
  if(t.dataset.sessionReplaceExercise!==undefined){
    var replaceEntry=S.sessionEdit&&S.sessionEdit.session.entries[+t.dataset.entry], replacement=S.profile.exercises[t.value];
    if(replaceEntry && replacement){
      var replacementSets;
      replaceEntry.exId=t.value;
      if(replacement.unilateral){
        replacementSets=replaceEntry.sets.filter(function(set){return set.side==='left' || set.pair===undefined;});
        if(!replacementSets.length) replacementSets=replaceEntry.sets.slice();
        var unilateralSets=[];
        replacementSets.forEach(function(set,pair){ unilateralSets.push(Object.assign({},set,{pair:pair,side:'left'})); unilateralSets.push(Object.assign({},set,{pair:pair,side:'right'})); });
        replaceEntry.sets=unilateralSets;
      }else{
        replacementSets=replaceEntry.sets.filter(function(set){return set.side!=='right';});
        replacementSets.forEach(function(set){ delete set.pair; delete set.side; });
        replaceEntry.sets=replacementSets;
      }
      replaceEntry.unilateral=!!replacement.unilateral;
      replaceEntry.cfg=null;
      render();
    }
    return;
  }
  if(t.dataset.sessionAddExercise!==undefined){
    var editExId=t.value, sessionEdit=S.sessionEdit;
    if(!sessionEdit || !editExId || !S.profile.exercises[editExId]) return;
    var exercise=S.profile.exercises[editExId], setCount=Math.max(1,Math.min(20,Number(exercise.sets)||3)), newSets=[];
    if(exercise.unilateral){
      for(var pair=0;pair<setCount;pair++){
        newSets.push({w:null,r:null,rir:null,type:'normal',pair:pair,side:'left',editorDone:false});
        newSets.push({w:null,r:null,rir:null,type:'normal',pair:pair,side:'right',editorDone:false});
      }
    }else{
      for(var i=0;i<setCount;i++) newSets.push({w:null,r:null,rir:null,type:'normal',editorDone:false});
    }
    sessionEdit.session.entries.push({exId:editExId,sets:newSets,unilateral:!!exercise.unilateral});
    sessionEdit.addPicker=false;
    render();
    return;
  }
  if(t.dataset.sessionEdit === 'type'){
    var edit = S.sessionEdit, entry = edit && edit.session.entries[+t.dataset.entry], set = entry && entry.sets[+t.dataset.set];
    if(!set || !Object.prototype.hasOwnProperty.call(SET_TYPES, t.value)) return;
    set.type = t.value;
    if(sessionEntryIsUnilateral(entry,S.profile.exercises[entry.exId]) && set.pair !== undefined){
      entry.sets.forEach(function(other){
        if(other.pair === set.pair) other.type = t.value;
      });
    }
    refreshSessionEditProgress(+t.dataset.entry);
    return;
  }
  if(t.dataset.routineProgram !== undefined && S.redit){
    S.redit.programId = t.value;
    return;
  }
  if(t.dataset.hc === 'warmupMode'){
    if(t.value !== 'auto' && t.value !== 'manual'){ render(); return; }
    applyEntryCfg(+t.dataset.ei, 'warmupMode', t.value);
    return;
  }
  if(t.dataset.it === 'warmupMode' && S.redit){
    var modeItem = S.redit.items[+t.dataset.i];
    if(!modeItem || (t.value !== 'auto' && t.value !== 'manual')){ render(); return; }
    modeItem.warmupMode = t.value;
    render(); return;
  }
  if(t.dataset.it === 'warmupPercent' && S.redit){
    var percentItem = S.redit.items[+t.dataset.i], routinePercent = num(t.value);
    if(!percentItem || routinePercent === null || routinePercent < 1 || routinePercent > 100){ render(); return; }
    if(!Array.isArray(percentItem.warmupPercents)) percentItem.warmupPercents = warmupSettings(percentItem).warmupPercents;
    percentItem.warmupPercents[+t.dataset.k] = routinePercent;
    render(); return;
  }
  if(t.dataset.it === 'specialSetType' && S.redit){
    var specialItem=S.redit.items[+t.dataset.i], specialIndex=+t.dataset.k;
    if(!specialItem||!SPECIAL_SET_TYPES.includes(t.value)){render();return;}
    specialItem.specialSets=specialSetTypes(specialItem);
    if(!Number.isInteger(specialIndex)||specialIndex<0||specialIndex>=specialItem.specialSets.length){render();return;}
    specialItem.specialSets[specialIndex]=t.value;
    render();return;
  }
  if(t.dataset.cfg === 'specialSetType'){
    var specialExercise=exById(t.dataset.id), exerciseSpecialIndex=+t.dataset.k;
    if(!specialExercise||!SPECIAL_SET_TYPES.includes(t.value)){render();return;}
    specialExercise.specialSets=specialSetTypes(specialExercise);
    if(!Number.isInteger(exerciseSpecialIndex)||exerciseSpecialIndex<0||exerciseSpecialIndex>=specialExercise.specialSets.length){render();return;}
    specialExercise.specialSets[exerciseSpecialIndex]=t.value;
    Store.saveProfile();render();return;
  }
  if(t.id === 'routine-file'){
    var routineFile=t.files&&t.files[0]; if(!routineFile)return;
    var routineReader=new FileReader(); routineReader.onload=function(){
      try {
        var parsed=safeJsonParseLocal(String(routineReader.result));
        if(!parsed) throw new Error('invalid routine');
        importRoutine(parsed);
      } catch(e){toast('El archivo no contiene una rutina válida de Sobrecarga');}
      t.value='';
    }; routineReader.readAsText(routineFile); return;
  }
  if(t.id === 'csv-file'){
    var csvFile = t.files && t.files[0];
    if(!csvFile) return;
    if(csvFile.size>MAX_CSV_IMPORT_BYTES){
      updateCsvImportProgress({phase:'error',message:'El archivo supera el límite de 5 MB.'});
      t.value='';
      render();
      toast('El archivo CSV supera el límite de 5 MB');
      return;
    }
    var csvReader = new FileReader();
    csvReader.onload = function(){
      t.value='';
      updateCsvImportProgress({phase:'processing'});
      render();
      setTimeout(function(){
        S.pendingCsvImport=null;
        try{
          S.pendingCsvImport=prepareCsvImport(String(csvReader.result),S.csvImportFormat,S.csvImportUnit||currentWeightUnit());
          updateCsvImportProgress(null);
          render();
          toast('Revisa la vista previa antes de combinar');
        }catch(error){
          console.error('No se pudo procesar el archivo CSV',error);
          var message=error.message==='No se encontraron filas de entrenamiento válidas'
            ? 'No se encontraron filas compatibles en el CSV'
            : error.message==='El CSV supera el límite de filas permitido'
              ? 'El CSV supera el límite de 100.000 filas'
              : 'El archivo no coincide con el formato seleccionado';
          updateCsvImportProgress({phase:'error',message:message});
          render();
          toast(message);
        }
      },0);
    };
    csvReader.onprogress=function(event){
      updateCsvImportProgress({phase:'reading',loaded:event.loaded,total:event.lengthComputable?event.total:csvFile.size});
    };
    csvReader.onerror = function(){
      var message='No se pudo leer el archivo CSV.';
      updateCsvImportProgress({phase:'error',message:message});
      t.value='';
      render();
      toast(message);
    };
    updateCsvImportProgress({phase:'reading',loaded:0,total:csvFile.size});
    csvReader.readAsText(csvFile); return;
  }
  if(t.id === 'backup-file'){
    var file = t.files && t.files[0];
    if(!file) return;
    var reader = new FileReader();
    reader.onload = function(){
      try {
        var parsed = safeJsonParseLocal(String(reader.result));
        var data = parsed ? SobrecargaBackup.migrateBackup(parsed) : null;
        if(!data || !validBackup(data)) throw new Error('invalid backup');
        S.pendingImport = data; render();
        toast('Respaldo listo para restaurar');
      } catch(e){ toast('El archivo no es un respaldo válido de Sobrecarga'); }
      t.value = '';
    };
    reader.onerror = function(){ toast('No se pudo leer el archivo'); t.value = ''; };
    reader.readAsText(file);
    return;
  }
  if(t.dataset.setting === 'restSeconds'){
    var seconds = Number(t.value);
    if(![60,90,120,180,300].includes(seconds)){ render(); return; }
    S.profile.settings.restSeconds = seconds; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'warmupRestSeconds'){
    var warmupSeconds = Number(t.value);
    if(![0,15,30,45,60,90,120].includes(warmupSeconds)){ render(); return; }
    S.profile.settings.warmupRestSeconds = warmupSeconds; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'weightUnit'){
    if(!['kg','lb'].includes(t.value)){ render(); return; }
    S.profile.settings.weightUnit=t.value; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'theme'){
    if(!['auto','light','dark'].includes(t.value)){ render(); return; }
    S.profile.settings.theme=t.value; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'reminderEnabled'){
    if(t.type!=='checkbox'){ render(); return; }
    S.profile.settings.reminderEnabled=t.checked; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'reminderIntervalDays'){
    var reminderDays=Number(t.value);
    if(![2,3,5,7].includes(reminderDays)){ render(); return; }
    S.profile.settings.reminderIntervalDays=reminderDays; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'trainingGoal'){
    if(!['hypertrophy','strength','volume'].includes(t.value)){ render(); return; }
    S.profile.settings.trainingGoal=t.value; Store.saveProfile(); render(); return;
  }
  if(t.dataset.setting === 'previousExerciseScope'){
    if(!['any','sameRoutine'].includes(t.value)){ render(); return; }
    S.profile.settings.previousExerciseScope=t.value; Store.saveProfile(); render(); return;
  }
  if(t.dataset.f === 'r' || t.dataset.f === 'w'){
    var autoEntry = S.draft.entries[+t.dataset.ei], autoRi=+t.dataset.ri;
    if(autoRi > 0 && autoEntry){
      var previousRestRow=autoEntry.rows[autoRi-1], currentRestRow=autoEntry.rows[autoRi];
      if(previousRestRow && currentRestRow && previousRestRow.restCompletedAt && !currentRestRow.restMs){
        currentRestRow.restMs=Math.max(0,Date.now()-previousRestRow.restCompletedAt);
        saveDraft();
      }
    }
  }
  if(t.dataset.it === 'unilateral'){
    var routineItem = S.redit && S.redit.items[+t.dataset.i];
    if(!routineItem || (t.value !== 'true' && t.value !== 'false')){ render(); return; }
    routineItem.unilateral = t.value === 'true'; render(); return;
  }
  if(t.dataset.hc === 'warmupPercent'){
    var percentValue = num(t.value);
    if(percentValue === null || percentValue < 1 || percentValue > 100){ render(); return; }
    applyEntryCfg(+t.dataset.ei, 'warmupPercent', percentValue, +t.dataset.k);
    return;
  }
  if(t.dataset.cfg === 'warmupMode'){
    if(t.value !== 'auto' && t.value !== 'manual'){ render(); return; }
    var modeExercise = exById(t.dataset.id);
    if(!modeExercise) return;
    modeExercise.warmupMode = t.value; Store.saveProfile(); render(); return;
  }
  if(t.dataset.cfg === 'warmupPercent'){
    var exercisePercent = num(t.value), percentExercise = exById(t.dataset.id);
    if(!percentExercise)return;
    if(exercisePercent === null || exercisePercent < 1 || exercisePercent > 100){
      toast('El porcentaje debe estar entre 1 y 100');
      t.value=String(warmupSettings(percentExercise).warmupPercents[+t.dataset.k]).replace('.',',');
      return;
    }
    percentExercise.warmupPercents = warmupSettings(percentExercise).warmupPercents;
    percentExercise.warmupPercents[+t.dataset.k] = exercisePercent;
    t.value=String(exercisePercent);
    Store.saveProfile(); return;
  }
  if(t.dataset.setType !== undefined){
    var setRow = S.draft.entries[+t.dataset.ei] && S.draft.entries[+t.dataset.ei].rows[+t.dataset.ri];
    if(!setRow || !Object.prototype.hasOwnProperty.call(SET_TYPES, t.value)){ render(); return; }
    if(setRow.type!==t.value){
      setRow.progression=t.value==='normal'||t.value==='topset';
      if(t.value==='warmup') setRow.progression=false;
      if(t.value==='dropset'){setRow.stage=1;setRow.targetMin=8;setRow.targetMax=12;}
      if(t.value==='topset'||t.value==='normal'){setRow.targetMin=Number(effEx(S.draft.entries[+t.dataset.ei]).min)||8;setRow.targetMax=Number(effEx(S.draft.entries[+t.dataset.ei]).max)||12;}
      if(t.value==='backoff'){setRow.targetMin=8;setRow.targetMax=12;}
      if(!setRow.slotId) setRow.slotId=uid('slot_');
    }
    cancelRestForRow(setRow);
    setRow.type = t.value; delete setRow.warm;
    delete setRow.restTriggered; delete setRow.restCompletedAt; delete setRow.restMs;
    delete setRow.restToken;
    saveDraft(); render(); return;
  }
  if(t.dataset.hc || t.dataset.hef !== undefined){
    if(t.dataset.hc === 'unilateral'){
      var cfgEntry = S.draft.entries[+t.dataset.ei];
      var hasLeftValues = cfgEntry && cfgEntry.rows.some(function(row){
        return row.left && [row.left.w, row.left.r, row.left.rir].some(function(value){ return String(value || '').trim() !== ''; });
      });
      applyEntryCfg(+t.dataset.ei, 'unilateral', t.value === 'true');
      if(t.value === 'false' && hasLeftValues) toast('En modo bilateral se usa el lado derecho; el detalle por lado se conserva durante este entreno.');
      return;
    }
    if(t.dataset.hc === 'progressionMode'){
      if(!['double','weight'].includes(t.value)){ render(); return; }
      applyEntryCfg(+t.dataset.ei, 'progressionMode', t.value);
      return;
    }
    var hcWeight=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(t.dataset.hc);
    var hv = hcWeight?toKg(t.value):num(t.value);
    if(hv === null){ render(); return; }
    if(t.dataset.hc) applyEntryCfg(+t.dataset.ei, t.dataset.hc, hv);
    else applyEntryCfg(+t.dataset.ei, 'ef', hv, +t.dataset.k);
    return;
  }
  if(S.redit && t.dataset.it){
    var it = S.redit.items[+t.dataset.i], k = t.dataset.it;
    if(k === 'progressionMode'){
      if(!it || !['double','weight'].includes(t.value)){ render(); return; }
      it.progressionMode=t.value; return;
    }
    var v0=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(k)?toKg(t.value):num(t.value);
    if(!it){return;}
    if(v0 === null){
      toast('Introduce un valor válido para el ajuste');
      t.value=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(k)?weightInput(it[k]):String(it[k]).replace('.',',');
      return;
    }
    if(k === 'sets'){
      var ns = Math.min(10, Math.max(1, Math.round(v0))), ef = [];
      for(var j=0;j<ns;j++) ef.push(it.efforts[j] !== undefined ? it.efforts[j] : (it.efforts.length ? it.efforts[it.efforts.length-1] : S.profile.settings.targetRir));
      it.sets = ns; it.efforts = ef;
    }
    if(k === 'warmupSets'){
      it.warmupSets = Math.min(10, Math.max(0, Math.round(v0)));
      it.warmupPercents = warmupSettings(it).warmupPercents;
    }
    if(k === 'warmupStep') it.warmupStep = Math.min(100, Math.max(0.05, v0));
    if(k === 'min'){ it.min = Math.min(50, Math.max(1, Math.round(v0))); if(it.max <= it.min) it.max = it.min + 1; }
    if(k === 'max'){ it.max = Math.min(60, Math.max(2, Math.round(v0))); if(it.min >= it.max) it.min = it.max - 1; }
    if(k === 'inc') it.inc = Math.min(25, Math.max(0.25, v0));
    if(k === 'loadStep') it.loadStep = Math.min(100, Math.max(0.05, v0));
    if(k === 'maxProgressIncrease') it.maxProgressIncrease = Math.min(100, Math.max(0, v0));
    if(Object.prototype.hasOwnProperty.call(it,k)){
      t.value=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(k)
        ? weightInput(it[k])
        : String(it[k]).replace('.',',');
    }
    return;
  }
  if(S.redit && t.dataset.ef !== undefined){
    var it2 = S.redit.items[+t.dataset.i], v1 = num(t.value);
    if(!it2){return;}
    if(v1 === null){
      toast('Introduce un valor válido para el esfuerzo');
      t.value=effInputVal(it2.efforts[+t.dataset.k]);
      return;
    }
    var rir = S.profile.settings.mode === 'rpe' ? 10 - v1 : v1;
    it2.efforts[+t.dataset.k] = Math.min(6, Math.max(0, rir));
    return;
  }
  var key = t.dataset.cfg; if(!key && t.dataset.cfg !== 'secondary-muscle') return;
  var ex = exById(t.dataset.id); if(!ex) return;
  if(key === 'substitution'){
    var substitutionEditor=t.closest('[data-substitution-editor]');
    var selectedVisibleSubstitutions=substitutionEditor
      ? Array.from(substitutionEditor.querySelectorAll('input[data-cfg="substitution"]:checked')).map(function(input){return input.value;})
      : [];
    var visibleSubstitutions=filteredSubstitutions(ex.id,'editor',ex.id);
    var hiddenSubstitutions=exerciseSubstitutions(ex.id).filter(function(id){return visibleSubstitutions.indexOf(id)<0;});
    ex.substitutions=hiddenSubstitutions.concat(selectedVisibleSubstitutions).filter(function(id,index,all){
      return id!==ex.id && all.indexOf(id)===index && exById(id) && !exById(id).archived;
    });
    Store.saveProfile(); render(); return;
  }
  if(key === 'muscle-group'){
    var defaultMuscle=MUSCLE_GROUP_DEFAULTS[t.value];
    if(!defaultMuscle || !Object.prototype.hasOwnProperty.call(MUSCLE_GROUPS,t.value)){render();return;}
    ex.muscle=defaultMuscle;
    if(ex.muscleMapping==='catalog'||ex.muscleMapping==='suggested'){
      delete ex.secondaryMuscles;
      delete ex.muscleMapping;
    }else if(Array.isArray(ex.secondaryMuscles)){
      ex.secondaryMuscles=ex.secondaryMuscles.filter(function(id){return id!==defaultMuscle;});
      ex.muscleMapping='manual';
    }
    Store.saveProfile();render();return;
  }
  if(key === 'equipment'){
    if(!Object.prototype.hasOwnProperty.call(EQUIPMENT_TYPES,t.value)){render();return;}
    ex.equipment=t.value; Store.saveProfile(); render(); return;
  }
  if(key === 'secondary-muscle' || t.dataset.cfg === 'secondary-muscle'){
    var container=t.closest('.secondary-muscle-grid');
    ex.secondaryMuscles=container ? Array.from(container.querySelectorAll('input[data-cfg="secondary-muscle"]:checked')).map(function(input){ return input.value; }).filter(function(id){ return id !== muscleId(ex) && MUSCLES[id]; }) : [];
    ex.muscleMapping='manual';
    Store.saveProfile(); render(); return;
  }
  if(key === 'loadMode'){
    if(!['external','bodyweight'].includes(t.value)){ render(); return; }
    ex.loadMode = t.value; Store.saveProfile(); render(); return;
  }
  if(key === 'progressionMode'){
    if(!['double','weight'].includes(t.value)){ render(); return; }
    ex.progressionMode=t.value; Store.saveProfile(); render(); return;
  }
  if(key === 'bodyweightPercent'){
    var bodyweightPercent=num(t.value);
    if(bodyweightPercent===null || bodyweightPercent<0 || bodyweightPercent>100){
      toast('El porcentaje debe estar entre 0 y 100');
      t.value=String(ex.bodyweightPercent===undefined?100:ex.bodyweightPercent).replace('.',',');
      return;
    }
    ex.bodyweightPercent=bodyweightPercent; Store.saveProfile(); return;
  }
  if(key === 'unilateral'){
    if(t.value !== 'true' && t.value !== 'false'){ render(); return; }
    var hadSideData = ex.unilateral && t.value === 'false' && S.draft.entries.some(function(en){
      return en.exId === ex.id && en.rows.some(function(row){
        return row.left && [row.left.w, row.left.r, row.left.rir].some(function(value){ return String(value || '').trim() !== ''; });
      });
    });
    ex.unilateral = t.value === 'true';
    S.draft.entries.forEach(function(en){ if(en.exId === ex.id) en.rows.forEach(function(row){ ensureRowMode(row, ex.unilateral); }); });
    Store.saveProfile(); saveDraft(); render();
    if(hadSideData) toast('En modo bilateral se usa el lado derecho; el detalle por lado se conserva durante este entreno.');
    return;
  }
  if(key === 'muscle'){
    if(!Object.prototype.hasOwnProperty.call(MUSCLES, t.value)){ render(); return; }
    ex.muscle = t.value;
    if(ex.muscleMapping==='catalog'){
      delete ex.secondaryMuscles;
      delete ex.muscleMapping;
    }else if(Array.isArray(ex.secondaryMuscles)){
      ex.secondaryMuscles = ex.secondaryMuscles.filter(function(id){ return id !== t.value; });
      ex.muscleMapping='manual';
    }
    Store.saveProfile(); render(); return;
  }
  var cfgWeight=['inc','loadStep','warmupStep','maxProgressIncrease'].includes(key);
  var v = cfgWeight?toKg(t.value):num(t.value);
  if(v === null){
    toast('Introduce un valor válido para el ajuste');
    t.value=cfgWeight?weightInput(key==='loadStep'?exerciseLoadStep(ex):ex[key]):String(ex[key]).replace('.',',');
    return;
  }
  if(key === 'sets') ex.sets = Math.min(10, Math.max(1, Math.round(v)));
  if(key === 'min'){ ex.min = Math.min(50, Math.max(1, Math.round(v))); if(ex.max <= ex.min) ex.max = ex.min + 1; }
  if(key === 'max'){ ex.max = Math.min(60, Math.max(2, Math.round(v))); if(ex.min >= ex.max) ex.min = ex.max - 1; }
  if(key === 'inc') ex.inc = Math.min(25, Math.max(0.25, v));
  if(key === 'loadStep') ex.loadStep = Math.min(100, Math.max(0.05, v));
  if(key === 'maxProgressIncrease') ex.maxProgressIncrease = Math.min(100, Math.max(0, v));
  if(key === 'warmupStep') ex.warmupStep = Math.min(100, Math.max(0.05, v));
  if(key === 'warmupSets'){
    ex.warmupSets = Math.min(10, Math.max(0, Math.round(v)));
    ex.warmupPercents = warmupSettings(ex).warmupPercents;
  }
  if(Object.prototype.hasOwnProperty.call(ex,key)){
    t.value=cfgWeight?weightInput(ex[key]):String(ex[key]).replace('.',',');
  }
  Store.saveProfile();
}
function onWorkoutKeydown(ev){
  if(ev.key==='Escape'&&S.loadingCalc&&S.loadingCalc.open){
    var closedCalc=S.loadingCalc;
    S.loadingCalc.open=false;
    render();
    if(Number.isInteger(closedCalc.entryIndex)){
      var trigger=$('.workout-calculator-trigger[data-ei="'+closedCalc.entryIndex+'"]');
      if(trigger) trigger.focus();
    }
    return;
  }
  if(ev.key==='Tab'&&S.loadingCalc&&S.loadingCalc.open){
    var sheet=$('.loading-sheet');
    if(sheet){
      var focusable=Array.from(sheet.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])'));
      if(focusable.length){
        var first=focusable[0], last=focusable[focusable.length-1];
        if(ev.shiftKey&&(document.activeElement===first||!sheet.contains(document.activeElement))){
          ev.preventDefault();last.focus();
        }else if(!ev.shiftKey&&document.activeElement===last){
          ev.preventDefault();first.focus();
        }
      }
    }
    return;
  }
  if(ev.key!=='Enter' || !ev.target.matches('input[data-f], select[data-f], textarea[data-f]')) return;
  var view=$('#view');
  if(!view || !ev.target.closest('section.card[data-ei]')) return;
  var inputs=Array.from(view.querySelectorAll('section.card[data-ei] input[data-f], section.card[data-ei] select[data-f], section.card[data-ei] textarea[data-f]'));
  var index=inputs.indexOf(ev.target);
  if(index<0) return;
  ev.preventDefault();
  if(ev.shiftKey && index>0){
    var prev=inputs[index-1];
    prev.focus();
    if(prev.select) prev.select();
    return;
  }
  var next=inputs[index+1];
  if(!next){ ev.target.blur(); return; }
  next.focus();
  if(next.select) next.select();
}

function createAutoBackup(){
  if(!S.ready) return;
  try { localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify({savedAt:Date.now(),profile:S.profile,sessions:S.sessions,draft:S.draft})); } catch(e){ toast('No se pudo crear la copia automática'); }
}
function readStoredBackup(key){
  try {
    var raw = localStorage.getItem(key);
    if(typeof raw !== 'string') return null;
    var value = (typeof SobrecargaBackup !== 'undefined' && SobrecargaBackup && typeof SobrecargaBackup.safeJsonParse === 'function') ? SobrecargaBackup.safeJsonParse(raw) : null;
    if(value === null){
      try { value = JSON.parse(raw); } catch(error){ return null; }
    }
    if(value !== null && typeof value === 'object'){
      var stack = [value];
      var seen = [];
      while(stack.length){
        var current = stack.pop();
        if(current === null || typeof current !== 'object') continue;
        if(seen.indexOf(current) >= 0) continue;
        seen.push(current);
        var proto = Object.getPrototypeOf(current);
        if(proto !== Object.prototype && proto !== Array.prototype && proto !== null) return null;
        Object.keys(current).forEach(function(key){
          if(key === '__proto__' || key === 'constructor' || key === 'prototype') { value = null; return; }
          if(current[key] && typeof current[key] === 'object') stack.push(current[key]);
        });
        if(value === null) break;
      }
    }
    return value && typeof value === 'object' ? value : null;
  } catch(error){ console.warn('No se pudo leer la información del respaldo',error); return null; }
}
function hasAutoBackup(){
  var backup=readStoredBackup(AUTO_BACKUP_KEY);
  return !!(backup && Number.isFinite(Number(backup.savedAt)) && Array.isArray(backup.sessions));
}
function backupTimestamp(value){
  var date=new Date(Number(value));
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('es-CL',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(date)
    : 'fecha no disponible';
}
function backupStatusHtml(){
  var automatic=readStoredBackup(AUTO_BACKUP_KEY), exported=readStoredBackup(BACKUP_EXPORT_KEY);
  var automaticStatus=automatic && Number.isFinite(Number(automatic.savedAt)) && Array.isArray(automatic.sessions)
    ? 'Última copia automática en este navegador: '+backupTimestamp(automatic.savedAt)+' · '+automatic.sessions.length+' entrenos.'
    : 'Aún no hay una copia automática disponible en este navegador.';
  var exportStatus=exported && Number.isFinite(Number(exported.requestedAt))
    ? 'Última descarga solicitada: '+backupTimestamp(exported.requestedAt)+' · '+(Number(exported.sessionCount)||0)+' entrenos. Comprueba que el archivo esté en tu dispositivo.'
    : 'Todavía no has solicitado una descarga de respaldo desde este dispositivo.';
  return '<div class="backup-status"><p><strong>'+esc(automaticStatus)+'</strong></p><p>'+esc(exportStatus)+'</p><p class="small muted">La copia automática solo está en este navegador; no sustituye un respaldo externo. Para mover tus datos, descarga el JSON y en el otro dispositivo usa «Restaurar respaldo». La importación combina los datos y conserva los registros existentes.</p></div>';
}
function restoreAutoBackup(){
  try {
    var backup=readStoredBackup(AUTO_BACKUP_KEY);
    var data=SobrecargaBackup.migrateBackup({format:'sobrecarga-backup',version:1,profile:backup&&backup.profile,sessions:backup&&backup.sessions});
    if(!backup || !data || !validBackup(data)) throw new Error('invalid');
    if(S.cloudUser && S.kind==='cloud' && !S.ready){
      toast('Espera a que termine de cargar la cuenta antes de restaurar la copia');
      return;
    }
    var merged=mergeBackupData(S.profile,S.sessions,normProfile(data.profile),data.sessions);
    var addedSessions=merged.sessions.length-S.sessions.length;
    var restoreScope=storageScopeGeneration;
    Store.replaceAll(merged.profile,merged.sessions).then(function(){
      if(!isCurrentStorageScope(restoreScope)) return;
      if(!S.cloudUser && !S.draft.entries.length && !S.draft.startedAt && backup.draft && Array.isArray(backup.draft.entries)) {
        S.draft=Object.assign(blankDraft(),backup.draft); saveDraft();
      }
      createAutoBackup();
      render(); toast('Copia automática restaurada: '+addedSessions+' entreno'+(addedSessions===1?' nuevo':'s nuevos')+' agregado'+(addedSessions===1?'':'s'));
    }).catch(function(error){
      if(!isCurrentStorageScope(restoreScope)) return;
      toast('Copia automática combinada aquí, pero no pudo sincronizarse' + (error && error.message ? ': ' + error.message : ''));
    });
  } catch(e){ toast('No hay una copia automática válida'); }
}
function anomalyWarnings(){
  if(!S.ready || !S.draft.entries.length) return;
  var suspicious=[];
  S.draft.entries.forEach(function(entry){
    var exercise=exById(entry.exId), exerciseName=exercise ? exercise.name : 'Ejercicio';
    var historyWeights=[];
    S.sessions.forEach(function(session){session.entries.forEach(function(oldEntry){if(oldEntry.exId===entry.exId) oldEntry.sets.forEach(function(set){if(validWeight(set.w)&&set.w>0)historyWeights.push(Number(set.w));});});});
    var historyMax=historyWeights.length?Math.max.apply(null,historyWeights):null;
    entry.rows&&entry.rows.forEach(function(row, rowIndex){
      var sets=[];
      if(row.right||row.left){sets=[{w:row.right&&row.right.w,r:row.right&&row.right.r,label:'derecho'},{w:row.left&&row.left.w,r:row.left&&row.left.r,label:'izquierdo'}];}
      else sets=[{w:row.w,r:row.r,label:'serie '+(rowIndex+1)}];
      sets.forEach(function(set){
        var weight=num(set.w), reps=num(set.r), reasons=[];
        if(weight!==null&&(weight>MAX_WEIGHT_KG||weight<0)) reasons.push('peso fuera de rango');
        if(reps!==null&&(reps>MAX_REPS||reps<0)) reasons.push('repeticiones fuera de rango');
        if(historyMax!==null&&weight!==null&&weight>0&&weight>historyMax*1.5) reasons.push('peso más de 50 % sobre tu récord');
        if(reasons.length) suspicious.push(exerciseName+' · serie '+(rowIndex+1)+' '+set.label+': '+reasons.join(', '));
      });
    });
  });
  var signature=suspicious.join('|');
  if(signature && signature!==S.anomalySignature){S.anomalySignature=signature; toast('Anomalías: '+suspicious.slice(0,2).join('. ')+(suspicious.length>2?' · Revisa '+suspicious.length+' valores':'')+' antes de guardar');}
  if(!signature) S.anomalySignature='';
}
window.addEventListener('beforeunload', function(event){ if(S.draft.entries.length && !S.justSaved){ event.preventDefault(); event.returnValue=''; } });

document.addEventListener('click', onClick);
document.addEventListener('input', onInput);
document.addEventListener('change', onChange);
document.addEventListener('keydown', onWorkoutKeydown);
window.addEventListener('offline',function(){
  if(S.kind==='cloud'){
    S.syncUnavailable=true;
    if(S.draft.entries.length) S.draftSaveState='localOnly';
    refreshDraftSaveStatus();
    toast('Sin conexión: tus cambios se guardan en este dispositivo');
  }
});
window.addEventListener('online',function(){
  if(S.kind!=='cloud') return;
  S.syncUnavailable=false;
  toast('Conexión recuperada; intentando sincronizar');
  if(S.draft.entries.length) saveDraft(true);
  if(profDirty) Store.flush().catch(function(error){ console.warn('No se pudo reintentar la sincronización del perfil',error); });
});
document.addEventListener('visibilitychange',function(){
  if(document.visibilityState!=='visible'||!S.screenAwake||screenWakeLock) return;
  requestScreenWakeLock().catch(function(error){
    S.screenAwake=false;
    render();
    console.warn('No se pudo reactivar la pantalla durante el entreno',error);
    toast('La pantalla ya no se mantendrá activa');
  });
});
setInterval(updateWorkoutClock, 1000);
setInterval(updateRestTimer, 250);
setInterval(createAutoBackup, 6*60*60*1000);
setInterval(anomalyWarnings, 30000);
var rz, rzWidth = window.innerWidth;
window.addEventListener('resize', function(){
  clearTimeout(rz);
  rz = setTimeout(function(){
    if(window.innerWidth === rzWidth) return;
    rzWidth = window.innerWidth;
    var active = document.activeElement;
    if(active && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)) return;
    if(S.ready && S.tab === 'ejercicios' && S.openEx) render();
  }, 200);
});

render();
Store.init();
})();
