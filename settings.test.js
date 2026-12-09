'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {render}=require('./settings.js');

const helpers={
  fmt:value=>String(value),
  loadToolSettingsHtml:()=>'<section>Barras y máquinas cargables</section>',
  goalsHtml:()=>'<section>Objetivos</section>',
  esc:value=>String(value),
  backupStatusHtml:()=>'<div class="backup-status">Estado del respaldo</div>',
  hasAutoBackup:()=>true
};

function makeState(overrides={}){
  return {
    profile:{settings:{
      weightUnit:'kg',
      theme:'auto',
      trainingGoal:'hypertrophy',
      mode:'rir',
      targetRir:2,
      restSeconds:90,
      warmupRestSeconds:45,
      reminderEnabled:false,
      reminderIntervalDays:3,
      previousExerciseScope:'any'
    }},
    sessions:[],
    kind:'local',
    syncUnavailable:false,
    confirm:null,
    pendingImport:null,
    ...overrides
  };
}

function renderSettings(section='home',state={},firebaseEnabled=false){
  return render({state:makeState({...state,settingsSection:section}),helpers,firebaseEnabled});
}

test('settings home shows categories without exposing their controls',()=>{
  const html=renderSettings('home',{},true);
  ['training','rest','calculator','progression','goals','account','data'].forEach(section=>{
    assert.match(html,new RegExp('data-section="'+section+'"'));
  });
  assert.match(html,/Personaliza cómo funciona Sobrecarga/);
  assert.match(html,/Calculadora de discos/);
  assert.match(html,/Datos y respaldos/);
  assert.doesNotMatch(html,/data-setting="weightUnit"/);
  assert.doesNotMatch(html,/data-act="cloud-sync"/);
  assert.doesNotMatch(html,/data-act="export"/);
});

test('training category keeps units, goal, and effort controls together',()=>{
  const html=renderSettings('training');
  assert.match(html,/data-setting="theme"[\s\S]*Automático según el dispositivo/);
  assert.match(html,/value="light">Claro/);
  assert.match(html,/value="dark">Oscuro/);
  assert.match(html,/data-setting="weightUnit"[\s\S]*Kilogramos \(kg\)/);
  assert.match(html,/data-setting="trainingGoal"[\s\S]*Hipertrofia/);
  assert.match(html,/aria-label="Escala de esfuerzo"/);
  assert.match(html,/RIR 2/);
  assert.match(html,/data-act="settings-home">‹ Ajustes/);
  assert.doesNotMatch(html,/data-setting="restSeconds"/);
});

test('rest, calculator, and progression options live in their own categories',()=>{
  const rest=renderSettings('rest');
  assert.match(rest,/data-setting="restSeconds"/);
  assert.match(rest,/data-setting="warmupRestSeconds"/);
  assert.match(rest,/data-setting="reminderEnabled"/);
  assert.doesNotMatch(rest,/data-setting="weightUnit"/);

  const calculator=renderSettings('calculator');
  assert.match(calculator,/Barras y máquinas cargables/);

  const progression=renderSettings('progression');
  assert.match(progression,/data-setting="previousExerciseScope"/);
  assert.match(progression,/Dos entrenos seguidos bajo el mínimo/);
});

test('goals and account pages keep their existing controls and status',()=>{
  assert.match(renderSettings('goals'),/Objetivos/);
  const html=renderSettings('account',{
    ready:false,
    cloudUser:{email:'user@example.test'},
    syncUnavailable:false,
    cloudSyncing:false,
    kind:'cloud'
  },true);
  assert.match(html,/Conectado como <strong>user@example\.test/);
  assert.match(html,/Cargando y verificando los datos de la cuenta/);
  assert.match(html,/data-act="cloud-sync" disabled/);
  assert.match(html,/data-act="cloud-signout"/);
});

test('data page offers Sobrecarga and Lyfta CSV formats and import preview',()=>{
  const html=renderSettings('data',{
    sessions:[{demo:true}],
    confirm:'wipe',
    csvImportFormat:'lyfta',
    csvExportFormat:'lyfta',
    pendingCsvImport:{
      source:'lyfta',
      sessions:[{},{}],
      setCount:12,
      newExerciseCount:3,
      duplicateCount:1,
      skippedRows:2,
      unmappedTypes:{},
      unassignedMuscleNames:['Dead Hang Stretch'],
      unknownEquipmentNames:['Bent Over Row']
    },
    pendingImport:{
      profile:{exercises:{a:{},b:{}},routines:{r:{}}},
      sessions:[{id:'one'}]
    }
  },true);
  assert.match(html,/Estado del respaldo/);
  assert.match(html,/data-act="auto-restore"/);
  assert.match(html,/data-act="export-csv"/);
  assert.match(html,/data-csv-import-format/);
  assert.match(html,/Límite: 5 MB y 100\.000 filas de datos/);
  assert.match(html,/data-csv-import-progress role="status" aria-live="polite"/);
  assert.match(html,/data-csv-import-unit/);
  assert.match(html,/data-csv-export-format/);
  assert.match(html,/data-csv-export-unit/);
  assert.match(html,/Vista previa · Lyfta/);
  assert.match(html,/2 entrenos nuevos, 12 series y 3 ejercicios nuevos/);
  assert.match(html,/Series sugeridas: cantidad más frecuente por sesión/);
  assert.match(html,/Dead Hang Stretch/);
  assert.match(html,/Bent Over Row/);
  assert.match(html,/data-act="csv-import-confirm"/);
  assert.match(html,/data-act="csv-import-cancel"/);
  assert.match(html,/data-act="demo-clear"/);
  assert.match(html,/data-act="wipe-ok"/);
  assert.match(html,/El respaldo contiene 2 ejercicios, 1 rutinas y 1 entrenos/);
  assert.match(html,/data-act="import-confirm"/);
  assert.match(html,/data-act="import-cancel"/);
});

test('CSV duplicado permite guardar solo las correcciones del perfil y sin inventar asignaciones',()=>{
  const html=renderSettings('data',{
    csvImportFormat:'lyfta',
    pendingCsvImport:{
      source:'lyfta',sessions:[],setCount:8,newExerciseCount:0,duplicateCount:2,
      profileChanged:true,unassignedMuscleNames:['Dead Hang Stretch'],
      unknownEquipmentNames:['Bent Over Row']
    }
  });
  assert.match(html,/0 entrenos nuevos, 8 series y 0 ejercicios nuevos/);
  assert.match(html,/Guardar correcciones del perfil/);
  assert.doesNotMatch(html,/data-act="csv-import-confirm" disabled/);
  assert.match(html,/Se conservarán como «Sin asignar»/);
  assert.match(html,/Se conservarán como «Otro \/ no indicado»; no se adivina/);
});

test('data page exposes accessible CSV import progress and errors',()=>{
  const progress=renderSettings('data',{
    csvImportProgress:{phase:'saving',completed:2,total:5,label:'Guardando entrenos en tu cuenta: 2 de 5…'}
  });
  assert.match(progress,/role="status" aria-live="polite"/);
  assert.match(progress,/Guardando entrenos en tu cuenta: 2 de 5/);
  assert.match(progress,/aria-label="Progreso de importación CSV"/);
});

test('account category is hidden when Firebase is not configured',()=>{
  const html=renderSettings('home');
  assert.doesNotMatch(html,/data-section="account"/);
  assert.equal(renderSettings('account').includes('Conectado como'),false);
  assert.match(renderSettings('invalid'),/class="list settings-category-list"/);
});
