'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Engine = require('./engine.js');
const {analyze, analyzeCore, effTxt, calculatePlateLoad} = Engine;
const catalog = require('./catalog.js');
const {createCloudDataStore, mergeCloudSessions} = require('./store.js');
const {migrateBackup, parseBackup, serializeBackup, stampSession, hasSessionConflict, csvSetType, csvSessionSignature, parseNumber} = require('./backup.js');

const rirSettings = {mode:'rir', targetRir:2};
const baseExercise = {sets:3, min:8, max:10, inc:2, efforts:[2,2,2]};
const set = (reps, rir=2, weight=60, type='normal') => ({w:weight, r:reps, rir, type});

test('rechaza JSON con claves peligrosas y protege la lectura del respaldo', () => {
  assert.ok(parseBackup('{"ok":true,"nested":{"answer":42}}'));
  assert.equal(parseBackup('{"__proto__":{"polluted":true}}'), null);
  assert.equal(parseBackup('{"constructor":{"prototype":{"polluted":true}}}'), null);
  assert.equal(require('./backup.js').safeJsonParse('{"__proto__":{"polluted":true}}'), null);
});

test('calcula discos por lado para barra y carga independiente por brazo', () => {
  const bar=calculatePlateLoad({type:'bar',baseWeight:20,plates:[20,10,5,2.5]},60);
  assert.equal(bar.exact,true);
  assert.equal(bar.lower.totalKg,60);
  assert.deepEqual(bar.lower.plates,[20]);
  const machine=calculatePlateLoad({type:'independent',baseWeight:0,plates:[10,1.3]},11.3);
  assert.equal(machine.exact,true);
  assert.equal(machine.lower.perArmKg,11.3);
  assert.equal(machine.lower.totalKg,22.6);
  assert.deepEqual(machine.lower.plates,[10,1.3]);
  assert.equal(calculatePlateLoad({type:'bar',baseWeight:20,plates:[2.5]},61).exact,false);
  assert.equal(calculatePlateLoad({type:'bar',baseWeight:20,plates:[20,20]},61).lower.totalKg,60);
  assert.equal(calculatePlateLoad({type:'unknown',baseWeight:0,plates:[]},10),null);
});

test('el catálogo de la app se carga antes del motor y conserva sus datos básicos', () => {
  const index=fs.readFileSync('./index.html','utf8');
  const serviceWorker=fs.readFileSync('./sw.js','utf8');
  assert.ok(index.indexOf('catalog.js?v=__BUILD_ID__')<index.indexOf('engine.js?v=__BUILD_ID__'));
  assert.ok(index.indexOf('csv.js?v=__BUILD_ID__')<index.indexOf('app.js?v=__BUILD_ID__'));
  assert.match(serviceWorker,/catalog\.js\?v=__BUILD_ID__/);
  assert.match(serviceWorker,/csv\.js\?v=__BUILD_ID__/);
  assert.equal(catalog.LIB.length,14);
  assert.equal(catalog.LIB[0].name,'Press banca');
  assert.equal(catalog.MUSCLES.chestMid,'Pecho medio');
  assert.equal(catalog.MUSCLE_GROUPS.shoulder,'Hombros');
  assert.equal(catalog.EQUIPMENT_TYPES.dumbbell,'Mancuernas');
  assert.equal(catalog.EQUIPMENT_TYPES.band,'Banda elástica');
  assert.equal(catalog.MEASUREMENT_FIELDS.bodyFat,'Grasa corporal');
  assert.equal(catalog.LEGACY_MUSCLE_IDS.back,'lats');
  assert.equal(catalog.EXERCISE_CATALOG.length,102);
  assert.equal(new Set(catalog.EXERCISE_CATALOG.map(exercise=>exercise.id)).size,catalog.EXERCISE_CATALOG.length);
  for(const exercise of catalog.EXERCISE_CATALOG){
    assert.ok(catalog.MUSCLES[exercise.primaryMuscle],`${exercise.name} debe tener músculo principal válido`);
    assert.ok(catalog.EQUIPMENT_TYPES[exercise.equipment],`${exercise.name} debe tener equipo válido`);
    assert.ok(exercise.secondaryMuscles.every(muscle=>catalog.MUSCLES[muscle]),`${exercise.name} debe tener músculos secundarios válidos`);
  }
  const normalize=value=>value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const aliases=new Map();
  for(const exercise of catalog.EXERCISE_CATALOG){
    for(const alias of [exercise.name,...exercise.aliases]){
      const key=normalize(alias);
      assert.ok(!aliases.has(key)||aliases.get(key)===exercise.id,`Alias ambiguo: ${alias}`);
      aliases.set(key,exercise.id);
    }
  }
});

test('el catálogo reconoce alias sin coincidencias parciales y solo completa ejercicios nuevos', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const extract=name=>{
    const match=source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(match,`Debe existir ${name}`);
    return match[0];
  };
  const context={
    Catalog:catalog,
    EXERCISE_CATALOG:catalog.EXERCISE_CATALOG,
    LIB:catalog.LIB,
    SobrecargaEngine:Engine,
    S:{profile:{exercises:{}}},
    Store:{saveProfile(){}},
    uid:()=> 'exercise-new'
  };
  vm.runInNewContext([
    extract('normalizeExerciseAlias'),
    extract('inferPrimaryMuscle'),
    extract('catalogExerciseMatch'),
    extract('inferEquipment'),
    extract('catalogExerciseDefaults'),
    extract('createBase'),
    'globalThis.catalogMatchForTest=catalogExerciseMatch;',
    'globalThis.inferMuscleForTest=inferPrimaryMuscle;',
    'globalThis.catalogDefaultsForTest=catalogExerciseDefaults;',
    'globalThis.createBaseForTest=createBase;',
    extract('pickerList'),
    'globalThis.pickerListForTest=pickerList;'
  ].join('\n'),context);

  assert.equal(context.catalogMatchForTest('  BENCH PRESS ').id,'press-banca');
  assert.equal(context.catalogMatchForTest('press banqueta'),null);
  assert.equal(context.catalogMatchForTest('rear delt raises').id,'pajaros-mancuerna');
  assert.equal(context.catalogMatchForTest('rear delt raises').primaryMuscle,'shoulderPosterior');
  assert.ok(!catalog.EXERCISE_CATALOG.find(exercise=>exercise.id==='elevaciones-laterales').aliases.includes('rear delt raises'));
  assert.equal(context.inferMuscleForTest('pullover'),'lats');
  assert.equal(context.inferMuscleForTest('Jalón agarre neutro con pausa'),'lats');
  assert.equal(context.inferMuscleForTest('Curl inclinado'),'bicepsShort');
  assert.equal(context.inferMuscleForTest('Curl femoral unilateral'),'hamstrings');
  assert.equal(context.inferMuscleForTest('Press militar con mancuernas'),'shoulderAnterior');
  assert.equal(context.inferMuscleForTest('Press hombros con mancuernas'),'shoulderAnterior');
  assert.equal(context.inferMuscleForTest('Press de piernas'),'quads');
  assert.equal(context.inferMuscleForTest('Elevaciones laterales en polea'),'shoulderLateral');
  assert.equal(context.inferMuscleForTest('Elevaciones frontales'),'shoulderAnterior');
  assert.equal(context.inferMuscleForTest('Elevaciones posteriores'),'shoulderPosterior');
  assert.equal(context.inferMuscleForTest('Flexiones'),'chestMid');
  assert.equal(context.inferMuscleForTest('Elevación de piernas colgado'),'rectusAbdominis');
  assert.equal(context.inferMuscleForTest('Flexión de cadera'),null);
  assert.equal(context.inferMuscleForTest('Flexión de cuello'),'neck');
  assert.equal(context.inferMuscleForTest('Flexión de brazos'),'chestMid');
  assert.equal(context.inferMuscleForTest('Press con mancuernas'),null);
  assert.equal(context.inferMuscleForTest('Press'),null);
  for(const exercise of catalog.EXERCISE_CATALOG){
    assert.equal(
      context.inferMuscleForTest(exercise.name),
      exercise.primaryMuscle,
      `${exercise.name} debe inferir el músculo principal del catálogo`
    );
  }
  const legExtension=context.catalogDefaultsForTest('leg extension');
  assert.equal(legExtension.muscle,'quads');
  assert.equal(legExtension.equipment,'machine');
  assert.deepEqual(Array.from(legExtension.secondaryMuscles),[]);
  assert.equal(context.catalogDefaultsForTest('movimiento inventado'),null);
  assert.equal(context.catalogDefaultsForTest('pullover').muscle,'lats');
  assert.equal(context.catalogDefaultsForTest('pullover').muscleMapping,'suggested');
  const lyftaExceptions={
    'Assisted Chest Dip':['chestMid','machine'],
    'Cable Standing Lat Pushdown':['lats','cable'],
    'Captains Chair Straight Leg Raise':['rectusAbdominis','bodyweight'],
    'Chest Dip':['chestMid','bodyweight'],
    'Chest Dip on Straight Bar':['chestMid','bodyweight'],
    'Lever Seated Calf Press':['calvesSoleus','machine'],
    'Standing Up Straight Crossovers':['chestMid','cable']
  };
  for(const [name,[muscle,equipment]] of Object.entries(lyftaExceptions)){
    const defaults=context.catalogDefaultsForTest(name);
    assert.deepEqual([defaults.muscle,defaults.equipment],[muscle,equipment],name);
  }
  assert.equal(context.catalogDefaultsForTest('Lever Alternating Narrow Grip Seated Row').equipment,'machine');
  assert.equal(context.catalogDefaultsForTest('Smith Low Bar Squat').equipment,'machine');
  assert.equal(context.catalogDefaultsForTest('Band front lateral raise').equipment,'band');
  const lyftaEquipment={
    'Bent Over Row':'barbell',
    'Drag Curl':'cable',
    'Incline Bench Press':'barbell',
    'Incline Triceps Extension':'barbell',
    'Lateral Raise':'dumbbell',
    'One Arm Bent-over Row':'dumbbell',
    'Revers Wrist Curl':'barbell',
    'Reverse Curl':'barbell',
    'Reverse Grip Curl':'barbell',
    'Seated Hammer Curl':'dumbbell',
    'Triceps Press':'bodyweight',
    'Triceps Pushdown':'cable'
  };
  for(const [name,equipment] of Object.entries(lyftaEquipment)){
    assert.equal(context.catalogDefaultsForTest(name).equipment,equipment,name);
  }
  assert.deepEqual(
    [context.catalogDefaultsForTest('Dead Hang Stretch').muscle,context.catalogDefaultsForTest('Dead Hang Stretch').equipment],
    ['unassigned','bodyweight']
  );

  const existing={id:'old',name:'bench press',sets:5,min:3,max:5,inc:1,muscle:'other',secondaryMuscles:['forearms']};
  context.S.profile.exercises={old:existing};
  assert.equal(context.createBaseForTest('Press banca'),'old');
  assert.equal(existing.sets,5);
  assert.equal(existing.muscle,'other');
  assert.deepEqual(existing.secondaryMuscles,['forearms']);

  context.S.profile.exercises={};
  const id=context.createBaseForTest('bench press');
  const created=context.S.profile.exercises[id];
  assert.equal(created.name,'bench press');
  assert.equal(created.catalogId,'press-banca');
  assert.equal(created.muscle,'chestMid');
  assert.deepEqual(Array.from(created.secondaryMuscles),['tricepsLateral','tricepsMedial','shoulderAnterior']);

  context.S={profile:{exercises:{}},draft:{entries:[]},redit:null};
  context.esc=value=>String(value);
  context.simpleMuscleSummaryName=id=>id==='lats'?'Espalda':'Pecho';
  const canonicalPicker=context.pickerListForTest('Press banca','day');
  assert.match(canonicalPicker,/data-lib="Press banca"/);
  assert.doesNotMatch(canonicalPicker,/data-act="create"/);
  const aliasPicker=context.pickerListForTest('bench press','day');
  assert.match(aliasPicker,/data-lib="Press banca"/);
  assert.match(aliasPicker,/Usar Press banca/);
  assert.doesNotMatch(aliasPicker,/data-act="create"/);
  const SpanishAliasPicker=context.pickerListForTest('Press de banca','day');
  assert.match(SpanishAliasPicker,/Usar Press banca/);
  assert.doesNotMatch(SpanishAliasPicker,/data-act="create"/);
  const inferredPicker=context.pickerListForTest('Pullover con cuerda','day');
  assert.match(inferredPicker,/Espalda · músculos sugeridos/);
  assert.match(inferredPicker,/data-act="create"/);
  context.S.profile.exercises={existing:{id:'existing',name:'bench press',sets:4,min:6,max:8,inc:1}};
  const existingPicker=context.pickerListForTest('bench press','day');
  assert.match(existingPicker,/data-id="existing"/);
  assert.doesNotMatch(existingPicker,/data-act="create"/);
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(app,/data-cfg="muscle-group"/);
  assert.match(app,/Elegir músculo específico \(avanzado\)/);
  assert.match(app,/Músculos: ' \+ esc\(exerciseMuscleSummary\(ex\)\)/);
});

test('el conteo histórico Lyfta excluye aproximaciones y cuenta una ronda izquierda/derecha como una serie',()=>{
  const source=fs.readFileSync('./app.js','utf8');
  const match=source.match(/function lyftaWorkSetCount\(entry\)\{[\s\S]*?\n\}/);
  assert.ok(match,'Debe existir lyftaWorkSetCount');
  const context={};
  vm.runInNewContext(match[0]+'\nglobalThis.countForTest=lyftaWorkSetCount;',context);
  const count=context.countForTest({sets:[
    {type:'warmup'},
    {type:'normal'},
    {type:'backoff'},
    {type:'dropset'},
    {type:'normal',side:'left',pair:0},
    {type:'normal',side:'right',pair:0},
    {type:'normal',side:'left',pair:1}
  ]});
  assert.equal(count,4);
});

test('la UI deja claro para nuevos usuarios qué músculo trabaja cada ejercicio', () => {
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(app,/function simpleMuscleSummaryName\(/);
  assert.match(app,/Pecho · medio/);
  assert.match(app,/Qué activa/);
  assert.match(app,/exerciseMuscleSummary\(ex\)/);
});

test('sube cuando las series requeridas llegan al máximo con esfuerzo razonable', () => {
  const result = analyze(baseExercise, [set(10), set(10), set(10)], null, rirSettings);
  assert.equal(result.status, 'sube');
  assert.equal(result.nextW, 62);
});

test('el motor presenta recomendaciones en la unidad elegida sin cambiar cálculos métricos', () => {
  const result=analyze(baseExercise,[set(10),set(10),set(10)],null,{...rirSettings,weightUnit:'lb'});
  assert.equal(result.nextW,62);
  assert.match(result.headline,/136,69 lb/);
  assert.match(result.detail,/136,69 lb/);
  const kgResult=analyze(baseExercise,[set(10),set(10),set(10)],null,rirSettings);
  assert.match(kgResult.headline,/62 kg/);
});

test('la meta por sesión etiqueta la recomendación según el objetivo elegido', () => {
  const strength = analyze(baseExercise,[set(10),set(10),set(10)],null,{...rirSettings,trainingGoal:'strength'});
  const volume = analyze(baseExercise,[set(8),set(9),set(9)],null,{...rirSettings,trainingGoal:'volume'});
  assert.match(strength.headline,/Fuerza/);
  assert.match(strength.detail,/objetivo actual: fuerza/i);
  assert.match(volume.headline,/Volumen/);
  assert.match(volume.detail,/objetivo actual: volumen/i);
});

test('ajusta la recomendación al incremento disponible del equipo', () => {
  const exercise = {...baseExercise, inc:2, loadStep:2};
  const result = analyze(exercise, [set(10,2,26), set(10,2,26), set(10,2,26)], null, rirSettings);
  assert.equal(result.progressTarget, 28);
  assert.equal(result.nextW, 28);
});

test('aplica el incremento disponible desde el peso actual, no desde cero', () => {
  const exercise = {...baseExercise, inc:7, loadStep:7};
  const result = analyze(exercise, [set(10,2,79), set(10,2,79), set(10,2,79)], null, rirSettings);
  assert.equal(result.progressTarget, 86);
  assert.equal(result.nextW, 86);
});

test('redondea el incremento al siguiente salto del equipo', () => {
  const exercise = {...baseExercise, inc:2, loadStep:2.5};
  const result = analyze(exercise, [set(10,2,26), set(10,2,26), set(10,2,26)], null, rirSettings);
  assert.equal(result.progressTarget, 28.5);
  assert.equal(result.nextW, 28.5);
});

test('mantiene el peso cuando el salto del equipo supera el máximo aceptable', () => {
  const exercise = {...baseExercise, inc:7, loadStep:7, maxProgressIncrease:5};
  const result = analyze(exercise, [set(10,2,79), set(10,2,79), set(10,2,79)], null, rirSettings);
  assert.equal(result.status, 'mantener');
  assert.equal(result.nextW, 79);
  assert.equal(result.progressTarget, 86);
  assert.match(result.detail, /supera tu límite configurado/);
});

test('permite elegir subir el peso al completar el mínimo de repeticiones', () => {
  const exercise = {...baseExercise, progressionMode:'weight'};
  const result = analyze(exercise, [set(8), set(8), set(8)], null, rirSettings);
  assert.equal(result.status, 'sube');
  assert.equal(result.nextW, 62);
  const doubleProgression = analyze(baseExercise, [set(8), set(8), set(8)], null, rirSettings);
  assert.equal(doubleProgression.status, 'reps');
});

test('sugiere descarga solo ante retroceso repetido en varios ejercicios', () => {
  assert.equal(Engine.suggestDeload([{status:'bajar'},{status:'bajar'}]), null);
  assert.deepEqual(Engine.suggestDeload([{status:'bajar'},{status:'bajar'},{status:'bajar'}]), {count:3,trigger:'repeated-low-reps'});
  assert.equal(Engine.suggestDeload(null), null);
});

test('las series normales extra se guardan pero no bloquean la subida', () => {
  const result = analyze(baseExercise, [set(10), set(10), set(10), set(6, 0)], null, rirSettings);
  assert.equal(result.status, 'sube');
  assert.deepEqual(result.reps, [10,10,10]);
});

test('el resumen semanal compara la tendencia con la semana previa y la etiqueta como mejor, igual o peor', () => {
  const source = fs.readFileSync('./app.js', 'utf8');
  const helper = source.match(/function weeklyProgressStatus\(current,previous\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context = {
    Number,
    Math,
    Intl: {
      NumberFormat: function(){
        return {format(value){ return String(Math.round(value)); }};
      }
    },
    historyTrend(current, previous){
      if(previous === 0) return current === 0 ? 'Sin cambios previos' : 'Nuevo periodo';
      var difference = current - previous;
      if(!difference) return 'Sin cambios';
      return (difference > 0 ? '↑ ' : '↓ ') + Math.round(Math.abs(difference) / previous * 100) + '% vs periodo anterior';
    }
  };
  vm.runInNewContext(helper[0] + ';globalThis.weeklyProgressStatusForTest = weeklyProgressStatus;', context);
  assert.equal(context.weeklyProgressStatusForTest({sessions:4, volume:15000, effectiveSets:20}, {sessions:3, volume:10000, effectiveSets:15}).status, 'mejor');
  assert.match(context.weeklyProgressStatusForTest({sessions:4, volume:15000, effectiveSets:20}, {sessions:3, volume:10000, effectiveSets:15}).detail, /volumen: \+50%/);
  assert.equal(context.weeklyProgressStatusForTest({sessions:4, volume:12000, effectiveSets:18}, {sessions:4, volume:13000, effectiveSets:20}).status, 'igual');
  assert.equal(context.weeklyProgressStatusForTest({sessions:2, volume:7000, effectiveSets:12}, {sessions:4, volume:13000, effectiveSets:20}).status, 'peor');
});

test('repite para confirmar si las series al máximo superan el esfuerzo pedido', () => {
  const result = analyze(baseExercise, [set(10,0), set(10,0), set(10,0)], null, rirSettings);
  assert.equal(result.status, 'confirma');
  assert.equal(result.nextW, 60);
});

test('propone una vuelta prudente tras una pausa y detecta una meseta', () => {
  const history = [1, 2, 3, 4].map(day => ({
    date: `2026-10-0${day}`,
    sets: [set(8), set(8), set(8)]
  }));
  const result = analyze(
    baseExercise,
    [set(8), set(8), set(8)],
    null,
    rirSettings,
    {history, currentDate:'2026-11-12'}
  );
  assert.deepEqual(result.signals.pause, {days:39, percent:10});
  assert.deepEqual(result.signals.plateau, {sessions:4, weight:60, reps:8});
});

test('marca un récord actual y distingue top set de back-off', () => {
  const history = [{
    date:'2026-11-10',
    sets:[
      {...set(6,2,70), type:'topset', progression:true},
      {...set(8,2,60), type:'backoff', progression:true}
    ]
  }];
  const result = analyze(
    baseExercise,
    [{...set(7,2,72.5), type:'topset', progression:true}, {...set(8,2,60), type:'backoff', progression:true}, set(8)],
    null,
    rirSettings,
    {history, currentDate:'2026-11-12'}
  );
  assert.equal(result.signals.record.kind, 'weight');
  assert.deepEqual(result.signals.structure, {topWeight:70, backoffWeight:60});
});

test('propone un salto mayor solo como señal cuando el esfuerzo fue muy cómodo', () => {
  const exercise = {...baseExercise, maxProgressIncrease:5};
  const result = analyze(exercise, [set(10,5), set(10,5), set(10,5)], null, rirSettings);
  assert.deepEqual(result.signals.easyJump, {from:2, to:4});
  assert.equal(result.nextW, 62);
});

test('propone sumar repeticiones cuando todavía no se llega al máximo', () => {
  const result = analyze(baseExercise, [set(8), set(9), set(9)], null, rirSettings);
  assert.equal(result.status, 'reps');
  assert.deepEqual(result.target, [9,10,10]);
});

test('baja el peso después de dos entrenos consecutivos bajo el mínimo', () => {
  const previous = [set(6), set(6), set(6)];
  const result = analyze(baseExercise, [set(5), set(6), set(6)], previous, rirSettings);
  assert.equal(result.status, 'bajar');
  assert.equal(result.nextW, 54);
});

test('redondea una bajada hacia un peso disponible', () => {
  const exercise = {...baseExercise, loadStep:2};
  const previous = [set(6,2,60), set(6,2,60), set(6,2,60)];
  const current = [set(5,2,60), set(6,2,60), set(6,2,60)];
  const result = analyze(exercise, current, previous, rirSettings);
  assert.equal(result.status, 'bajar');
  assert.equal(result.nextW, 54);
});

test('solo las series elegidas guían la progresión y admiten objetivos distintos', () => {
  const result = analyze(baseExercise, [set(10,2,60,'warmup'), set(10), set(10), set(10)], null, rirSettings);
  assert.equal(result.status, 'sube');
  assert.deepEqual(result.reps, [10,10,10]);

  const topAndBackoff=analyzeCore({
    sets:1,min:8,max:12,inc:2.5,efforts:[2],
    setPlan:[{type:'topset',progression:true,repsMin:6,repsMax:10,targetRir:2}]
  },[
    {w:60,r:10,rir:2,type:'topset',progression:true,targetMin:6,targetMax:10,targetRir:2},
    {w:54,r:12,rir:1,type:'backoff',progression:false,targetMin:8,targetMax:12,targetRir:2}
  ],null,rirSettings);
  assert.equal(topAndBackoff.status,'sube');
  assert.deepEqual(topAndBackoff.reps,[10]);
  assert.deepEqual(topAndBackoff.target,[6]);
});

test('espera ambas partes de cada ronda unilateral', () => {
  const exercise = {...baseExercise, unilateral:true};
  const incomplete = [0,1,2].map(pair => ({...set(10), pair, side:'right'}));
  assert.equal(analyze(exercise, incomplete, null, rirSettings), null);

  const complete = incomplete.flatMap((right, pair) => [
    right,
    {...set(10), pair, side:'left'}
  ]);
  assert.equal(analyze(exercise, complete, null, rirSettings).status, 'sube');
});

test('la PWA y la publicación incluyen recursos y actualización offline', () => {
  const sw=fs.readFileSync('./sw.js','utf8');
  const index=fs.readFileSync('./index.html','utf8');
  const manifest=JSON.parse(fs.readFileSync('./manifest.webmanifest','utf8'));
  const workflow=fs.readFileSync('./.github/workflows/pages.yml','utf8');
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(sw,/clients\.claim/);
  assert.match(sw,/SKIP_WAITING/);
  assert.match(index,/app\.js\?v=__BUILD_ID__/);
  assert.match(index,/store\.js\?v=__BUILD_ID__/);
  assert.match(index,/var buildId='__BUILD_ID__'[\s\S]*serviceWorker\.register\('\.\/sw\.js\?v='\+buildId\)/);
  assert.match(index,/id="pwa-update" hidden role="status" aria-live="polite"/);
  assert.match(index,/Actualizar la aplicación/);
  assert.match(sw,/app\.js\?v=__BUILD_ID__/);
  assert.match(sw,/store\.js\?v=__BUILD_ID__/);
  assert.match(workflow,/BUILD_ID: \$\{\{ github\.sha \}\}[\s\S]*sed -i .*index\.html sw\.js/);
  assert.match(workflow,/Verify deployed asset versions[\s\S]*grep -q '__BUILD_ID__' index\.html sw\.js/);
  assert.match(workflow,/grep -Fq "app\.js\?v=\$\{BUILD_ID\}" index\.html/);
  assert.match(workflow,/grep -Fq "sobrecarga-\$\{BUILD_ID\}" sw\.js/);
  assert.match(app,/Store\.firebaseDb = firebase\.firestore\(firebaseApp\);/);
  assert.doesNotMatch(app,/experimentalForceLongPolling|experimentalAutoDetectLongPolling/);
  assert.equal(manifest.display,'standalone');
  assert.match(workflow,/actions\/deploy-pages/);
  assert.match(app,/window\.addEventListener\('offline'/);
  assert.match(app,/window\.addEventListener\('online'/);
  assert.match(app,/tus cambios se guardan en este dispositivo/);
  assert.match(app,/intentando sincronizar/);
  assert.match(app,/navigator\.onLine===false/);
  assert.match(app,/No hay conexión a internet; tus datos locales se conservaron/);
  assert.match(app,/function draftValidationIssues\(\)/);
  assert.match(app,/Peso, reps y esfuerzo deben ser válidos/);
});

test('el Service Worker entrega la respuesta aunque falle su copia offline', async () => {
  const source=fs.readFileSync('./sw.js','utf8');
  let fetchHandler, responsePromise;
  const pendingWrites=[];
  const response={ok:true,clone(){throw new TypeError('Response body is already used');}};
  const context={
    URL,
    self:{location:{origin:'https://example.test'},addEventListener(type,handler){if(type==='fetch') fetchHandler=handler;}},
    caches:{match:async()=>null,open:async()=>({put:async()=>{}})},
    fetch:async()=>response,
    console:{warn(){}}
  };
  vm.runInNewContext(source,context);
  fetchHandler({
    request:{method:'GET',mode:'navigate',url:'https://example.test/app.js'},
    respondWith(promise){responsePromise=promise;},
    waitUntil(promise){pendingWrites.push(promise);}
  });
  assert.equal(await responsePromise,response);
  await Promise.all(pendingWrites);
});

test('la sección Yo incluye resumen, ejercicios y medidas corporales', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const profile=fs.readFileSync('./profile.js','utf8');
  const index=fs.readFileSync('./index.html','utf8');
  assert.match(app,/function viewProfile/);
  assert.match(app,/return Profile\.render\(/);
  assert.match(profile,/helpers\.profileSummary\(\)/);
  assert.match(profile,/profileExercises\(state,helpers\)/);
  assert.match(profile,/profileMeasurements\(state,options\.measurementFields,helpers\)/);
  assert.match(app,/measurements:\[\]/);
  assert.match(profile,/measurement-save/);
  assert.match(index,/data-tab="yo"/);
  assert.match(index,/profile\.js\?v=__BUILD_ID__/);
});

test('fatiga, anomalías y accesibilidad están integradas en la interfaz', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const profile=fs.readFileSync('./profile.js','utf8');
  const index=fs.readFileSync('./index.html','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  assert.match(app,/function recoveryHtml\(\)/);
  assert.match(app,/no mide la recuperación fisiológica/i);
  assert.match(app,/esfuerzo registrado/);
  assert.match(app,/peso más de 50 % sobre tu récord/);
  assert.match(profile,/class="seg profile-nav" role="group"/);
  assert.match(profile,/aria-pressed="\x27\+\(section===item\[0\]\)\+\x27"/);
  assert.match(index,/aria-controls="view"/);
  assert.match(index,/<nav class="tabs" aria-label="Secciones de la aplicación"><div class="in">/);
  assert.doesNotMatch(index,/role="tablist"|role="tab"/);
  assert.match(app,/if\(selected\) b\.setAttribute\('aria-current', 'page'\)/);
  assert.match(styles,/prefers-reduced-motion: reduce\)\{[\s\S]*?scroll-behavior:auto[\s\S]*?\.loading-mark,\.loading-card span\{animation:none\}/);
});

test('la recuperación separa carga objetiva reciente y autoevaluación opcional', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function muscleRecoverySummary\(today\)\{[\s\S]*?\n\}/);
  const labels=source.match(/function recoveryRatingLabel\(level\)\{[\s\S]*?\n\}\nfunction recoveryEstimateLabel\(load\)\{[\s\S]*?\n\}/);
  assert.ok(helper && labels);
  const context={
    S:{profile:{recoveryRatings:{}},sessions:[
      {date:'2026-10-31',entries:[{exId:'press',sets:[{rir:0}]}]},
      {date:'2026-10-28',entries:[{exId:'press',sets:[{rir:2}]}]},
      {date:'2026-10-25',entries:[{exId:'press',sets:[{rir:2}]}]},
      {date:'2026-10-20',entries:[{exId:'press',sets:[{rir:0}]}]}
    ]},
    parseISO:value=>new Date(Number(value.slice(0,4)),Number(value.slice(5,7))-1,Number(value.slice(8,10))),
    iso:date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`,
    entryEffectiveSets:()=>1,
    exById:()=>({muscle:'chestMid'}),
    muscleAssignments:()=>[{id:'chestMid',factor:1}],
    SobrecargaEngine:{
      groupFactors:assignments=>({chest:assignments[0].factor}),
      isEffectiveSet:set=>set.rir===undefined||set.rir<=4
    },
    Object,Date,Math,Number
  };
  vm.runInNewContext(helper[0]+';'+labels[0]+';globalThis.summaryForTest=muscleRecoverySummary;globalThis.ratingForTest=recoveryRatingLabel;globalThis.estimateForTest=recoveryEstimateLabel;',context);
  const summary=context.summaryForTest('2026-10-31');
  assert.equal(summary.chest.lastStimulus,'2026-10-31');
  assert.ok(Math.abs(summary.chest.load-1.95)<0.0001);
  assert.equal(context.ratingForTest(3),'Muy fatigado');
  assert.equal(context.ratingForTest(0),'Sin autoevaluación');
  assert.equal(context.estimateForTest(0),'Ninguna reciente');
  assert.equal(context.estimateForTest(0.5),'Baja');
  assert.equal(context.estimateForTest(1.5),'Moderada');
  assert.equal(context.estimateForTest(4),'Alta');
  assert.match(source,/Sin datos suficientes/);
  assert.match(source,/Sin carga reciente/);
  assert.match(source,/data-level=.*estimateLevel/);
  assert.match(source,/Tu sensación · autoevaluación de hoy/);
  assert.match(source,/no mide la recuperación fisiológica/i);
  assert.match(source,/data-recovery-group=/);
  assert.match(source,/S\.profile\.recoveryRatings\[recoveryGroup\]=\{level:Number\(t\.value\),date:iso\(new Date\(\)\)\}/);
});

test('el recordatorio configurable es interno, opcional y respeta intervalo y descarte diario', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const settings=fs.readFileSync('./settings.js','utf8');
  const helper=source.match(/function workoutReminderHtml\(latest\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const dismissed=new Map();
  const today=new Date(2026,9,31);
  const FixedDate=function(value){return value===undefined?today:new Date(value);};
  FixedDate.parse=Date.parse;
  const context={
    S:{profile:{settings:{reminderEnabled:true,reminderIntervalDays:3}}},
    validDate:value=>/^\d{4}-\d{2}-\d{2}$/.test(value),
    iso:()=> '2026-10-31',
    Date:FixedDate,
    Number,Math,
    localStorage:{getItem:key=>dismissed.get(key)||null},
    REMINDER_DISMISSED_KEY:'dismissed',
    esc:String
  };
  vm.runInNewContext(helper[0]+';globalThis.reminderForTest=workoutReminderHtml;',context);
  const latest={id:'last-session',date:'2026-10-28'};
  assert.match(context.reminderForTest(latest),/Han pasado 3 días/);
  assert.equal(context.reminderForTest({...latest,date:'2026-10-29'}),'');
  dismissed.set('dismissed','last-session:2026-10-31');
  assert.equal(context.reminderForTest(latest),'');
  context.S.profile.settings.reminderEnabled=false;
  assert.equal(context.reminderForTest(latest),'');
  assert.match(settings,/data-setting="reminderEnabled"/);
});

test('la sección Tus datos muestra fecha y alcance de respaldos', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function readStoredBackup\(key\)\{[\s\S]*?\n\}\nfunction hasAutoBackup\(\)\{[\s\S]*?\n\}\nfunction backupTimestamp\(value\)\{[\s\S]*?\n\}\nfunction backupStatusHtml\(\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const stored=new Map([
    ['auto',{savedAt:1793480000000,sessions:[{id:'one'},{id:'two'}]}],
    ['export',{requestedAt:1793480000000,sessionCount:2}]
  ]);
  const context={
    localStorage:{getItem:key=>JSON.stringify(stored.get(key)||null)},
    console,Number,Date,Intl,esc:String,
    AUTO_BACKUP_KEY:'auto',BACKUP_EXPORT_KEY:'export'
  };
  vm.runInNewContext(helper[0]+';globalThis.backupStatusForTest=backupStatusHtml;globalThis.hasBackupForTest=hasAutoBackup;',context);
  assert.equal(context.hasBackupForTest(),true);
  const status=context.backupStatusForTest();
  assert.match(status,/2 entrenos/);
  assert.match(status,/Última copia automática en este navegador/);
  assert.match(status,/Última descarga solicitada/);
  assert.match(status,/Comprueba que el archivo esté en tu dispositivo/);
  assert.match(status,/Para mover tus datos, descarga el JSON/);
  assert.match(status,/La copia automática solo está en este navegador/);
  assert.match(source,/Respaldo restaurado[\s\S]*addedSessions/);
  assert.match(source,/createAutoBackup\(\);\s*render\(\);\s*toast\('Copia automática restaurada/);
});

test('permite peso cero para ejercicios con carga corporal', () => {
  const result = analyze(baseExercise, [set(10, 2, 0), set(10, 2, 0), set(10, 2, 0)], null, rirSettings);
  assert.equal(result.status, 'sube');
  assert.equal(result.W, 0);
});

test('el motor usa ajustes explícitos para formatear RIR/RPE y objetivos', () => {
  assert.equal(effTxt(1, {mode:'rpe'}), 'RPE 9');
  const result = analyzeCore(baseExercise, [set(10), set(10), set(10)], null, {mode:'rpe', targetRir:2});
  assert.match(result.detail, /RPE 8/);
});

test('la carga corporal y los músculos secundarios están integrados en la interfaz', () => {
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(app,/loadMode !== 'bodyweight'/);
  assert.match(app,/Peso corporal \+ carga añadida/);
  assert.match(app,/effectiveWeight\(/);
  assert.match(app,/normalizedSecondaryMuscles/);
  assert.match(app,/Porcentaje del peso corporal que se desplaza/);
  assert.equal(require('./engine.js').muscleAssignments('chestMid',['tricepsLateral'])[1].factor,0.5);
});

test('los sellos detectan cambios, dispositivos y sesiones borradas sin sobrescribirlas', () => {
  assert.equal(hasSessionConflict({updatedAt:20,updatedBy:'device-a'},10,'device-b'),true);
  assert.equal(hasSessionConflict({updatedAt:10,updatedBy:'device-a'},10,'device-b'),false);
  assert.equal(hasSessionConflict({updatedAt:10,updatedBy:'device-b'},10,'device-b'),false);
  assert.equal(hasSessionConflict(undefined,10,'device-b',false),true);
  assert.equal(hasSessionConflict({},undefined,'device-b'),false);
  assert.equal(hasSessionConflict({updatedAt:10,updatedBy:'device-b'},10,'device-b'),false);
  const stamped=stampSession({id:'s1',ts:100},'device-a:tab-1',200);
  assert.equal(stamped.updatedAt,200);
  assert.equal(stamped.updatedBy,'device-a:tab-1');
});

test('los respaldos hacen una ida y vuelta sin perder entrenos ni perfil', () => {
  const source={
    format:'sobrecarga-backup', version:1,
    profile:{settings:{mode:'rir'}, exercises:{press:{name:'Press'}}, routines:{}, programs:{}, goals:{}, measurements:[{date:'2026-01-01',weight:80}]},
    sessions:[{id:'s1',date:'2026-01-01',entries:[{exId:'press',sets:[{w:60,r:10,rir:2,type:'normal'}]}]}]
  };
  const restored=parseBackup(serializeBackup(source));
  assert.deepEqual(restored.profile, source.profile);
  assert.equal(restored.sessions.length,1);
  assert.equal(restored.sessions[0].id,'s1');
  assert.deepEqual(restored.sessions[0].entries,source.sessions[0].entries);
  assert.equal(typeof restored.sessions[0].updatedAt,'number');
  assert.equal(restored.sessions[0].updatedBy,'backup');
});

test('peso corporal cero nunca recomienda bajar de peso', () => {
  const exercise={sets:3,min:8,max:10,inc:2.5, loadMode:'bodyweight'};
  const previous=[set(6,2,0),set(6,2,0),set(6,2,0)];
  const result=analyze(exercise,[set(5,2,0),set(6,2,0),set(6,2,0)],previous,{mode:'rir',targetRir:2});
  assert.notEqual(result.status,'bajar');
});

test('normaliza tipos de CSV sin cambiar tipos válidos ni producir tipos inválidos', () => {
  assert.equal(csvSetType('backoff'),'backoff');
  assert.equal(csvSetType('dropset'),'dropset');
  assert.equal(csvSetType('drop'),'dropset');
  assert.equal(csvSetType('failure'),'normal');
  assert.equal(csvSetType('rest-pause'),'restpause');
});

test('la importación CSV conserva duración explícita de cero y usa 60 si falta', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function ownCsvSessions\(records\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={
    Object,Date,KG_PER_LB:0.45359237,
    num:value=>value===null||value===undefined||String(value).trim()===''?null:Number(value),
    validDate:value=>/^\d{4}-\d{2}-\d{2}$/.test(value),
    validWeight:value=>Number.isFinite(value)&&value>=0&&value<=1000,
    validReps:value=>Number.isFinite(value)&&value>0&&value<=500,
    csvSetType:value=>value||'normal'
  };
  vm.runInNewContext(helper[0]+';globalThis.ownCsvSessionsForTest=ownCsvSessions;',context);
  const parsed=context.ownCsvSessionsForTest([
    {date:'2026-01-01',exercise:'Press',weight:'20',reps:'8',duration_min:'0'},
    {date:'2026-01-02',exercise:'Press',weight:'20',reps:'8',duration_min:'35'},
    {date:'2026-01-03',exercise:'Press',weight:'20',reps:'8'}
  ]);
  assert.deepEqual(Array.from(parsed.sessions,duration=>duration.durationMs),[0,2100000,3600000]);
});

test('parsea números completos con coma decimal y rechaza texto agregado', () => {
  assert.equal(parseNumber('60'),60);
  assert.equal(parseNumber(' 2,5 '),2.5);
  assert.equal(parseNumber('.75'),0.75);
  assert.equal(parseNumber(''),null);
  assert.equal(parseNumber('60kg'),null);
  assert.equal(parseNumber('1.2.3'),null);
});

test('la firma CSV distingue esfuerzo y lado de cada ronda', () => {
  const left=[{exId:'curl',sets:[{w:12,r:10,rir:2,type:'normal',side:'left',pair:0}]}];
  const right=[{exId:'curl',sets:[{w:12,r:10,rir:2,type:'normal',side:'right',pair:0}]}];
  const changedEffort=[{exId:'curl',sets:[{w:12,r:10,rir:1,type:'normal',side:'left',pair:0}]}];
  assert.notEqual(csvSessionSignature(left),csvSessionSignature(right));
  assert.notEqual(csvSessionSignature(left),csvSessionSignature(changedEffort));
  assert.equal(csvSessionSignature(left),csvSessionSignature([{exId:'curl',sets:[{w:12,r:10,rir:2,type:'normal',side:'left',pair:0}],unilateral:true}]));
});

test('no baja de peso cuando el siguiente peso disponible es cero o negativo', () => {
  const exercise={sets:3,min:8,max:10,inc:5,loadStep:5};
  const previous=[set(6,2,5),set(6,2,5),set(6,2,5)];
  const result=analyze(exercise,[set(5,2,5),set(6,2,5),set(6,2,5)],previous,{mode:'rir',targetRir:2});
  assert.equal(result.status,'mantener');
});

test('los respaldos migran formatos antiguos sin aceptar versiones futuras', () => {
  const migrated=migrateBackup({version:1,profile:{},sessions:[{id:'s1',ts:1704067200000}]});
  assert.equal(migrated.version,1);
  assert.equal(migrated.sessions[0].updatedBy,'backup');
  assert.equal(migrateBackup({version:2,profile:{},sessions:[]}),null);
});

test('la carga corporal se convierte una sola vez y también en récords y gráficos', () => {
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(app,/entriesFor\(exId\)[\s\S]*?sets\.concat\(e\.sets\)/);
  assert.match(app,/var sets = effectiveSetsFor\(ex, entry\.sets, session\.date\)/);
  assert.match(app,/effectiveSetsFor\(ex,h\.sets,h\.date\)/);
  assert.doesNotMatch(app,/sets\.concat\(effectiveSetsFor\(exById/);
});

test('series duras cuentan para hipertrofia independientemente del tipo', () => {
  const {isEffectiveSet, countEffectiveSets} = require('./engine.js');
  assert.equal(isEffectiveSet(set(10,1)),true);
  assert.equal(isEffectiveSet(set(10,8)),false);
  assert.equal(isEffectiveSet(set(10,1,60,'backoff')),true);
  assert.equal(isEffectiveSet(set(10,2,60,'dropset')),true);
  assert.equal(isEffectiveSet(set(10,2,60,'restpause')),true);
  assert.equal(isEffectiveSet(set(10,null,60,'warmup')),false);
  assert.equal(isEffectiveSet({w:60,r:10,type:'normal'}),true);
  assert.equal(isEffectiveSet(set(10,'no válido')),false);
  assert.equal(countEffectiveSets([set(10,1),set(10,8),set(10,1,60,'backoff')],false),2);
  assert.equal(require('./engine.js').entryVolume([set(10,8),set(10,1,60,'backoff')],false),1200);
});

test('el volumen de unilaterales exige pares completos incluso en series especiales', () => {
  const {entryVolume,countEffectiveSets,isUnilateralEntry} = require('./engine.js');
  const sets=[
    {...set(10,1,12),pair:0,side:'right'},
    {...set(10,1,12),pair:0,side:'left'},
    {...set(8,1,8,'dropset'),pair:1,side:'right'},
    {...set(8,1,8,'dropset'),pair:1,side:'left'},
    {...set(10,1,50,'backoff'),pair:2,side:'right'}
  ];
  assert.equal(entryVolume(sets,true),368);
  assert.equal(countEffectiveSets(sets,true),2);
  assert.equal(isUnilateralEntry({sets:[{pair:0,side:'left'}]},null),true);
  const historicalBilateral={sets:[set(10,2,12),set(10,2,12),set(10,2,12)]};
  assert.equal(isUnilateralEntry(historicalBilateral),false);
  assert.equal(countEffectiveSets(historicalBilateral.sets,isUnilateralEntry(historicalBilateral)),3);
});

test('los accesorios aislados no heredan secundarios de su grupo', () => {
  const {inferSecondaryMuscles}=require('./engine.js');
  assert.deepEqual(inferSecondaryMuscles('shoulderLateral','Elevaciones laterales'),[]);
  assert.deepEqual(inferSecondaryMuscles('tricepsLong','Extensión de tríceps en polea'),[]);
  assert.deepEqual(inferSecondaryMuscles('quads','Extensión de cuádriceps'),[]);
  assert.deepEqual(inferSecondaryMuscles('hamstrings','Curl femoral'),[]);
  assert.deepEqual(inferSecondaryMuscles('calvesGastro','Elevación de talones'),[]);
  assert.deepEqual(inferSecondaryMuscles('bicepsShort','Curl de bíceps'),[]);
  assert.deepEqual(inferSecondaryMuscles('chestMid','Aperturas'),[]);
  assert.deepEqual(inferSecondaryMuscles('chestMid','Press banca'),['tricepsLateral','tricepsMedial','shoulderAnterior']);
  assert.deepEqual(inferSecondaryMuscles('chestMid','Push-ups'),['tricepsLateral','tricepsMedial','shoulderAnterior']);
  assert.deepEqual(inferSecondaryMuscles('chestMid','Flexiones'),['tricepsLateral','tricepsMedial','shoulderAnterior']);
  assert.deepEqual(inferSecondaryMuscles('quads','Zancadas'),['glutesMax','adductors']);
  assert.deepEqual(inferSecondaryMuscles('quads','Leg press'),['glutesMax','adductors']);
  assert.deepEqual(inferSecondaryMuscles('hamstrings','Romanian deadlift'),['glutesMax','lowerBack']);
  assert.deepEqual(inferSecondaryMuscles('lowerBack','Hyperextensions'),['glutesMax']);
  assert.deepEqual(inferSecondaryMuscles('lats','Pullover'),[]);
});

test('el catálogo ofrece asignaciones conocidas y aisladas sin inferencias inventadas', () => {
  const {curatedMuscleProfile,inferSecondaryMuscles}=require('./engine.js');
  assert.deepEqual(curatedMuscleProfile('Press banca'),{
    muscle:'chestMid',equipment:'barbell',secondaryMuscles:['tricepsLateral','tricepsMedial','shoulderAnterior']
  });
  assert.deepEqual(curatedMuscleProfile('JALÓN AL PECHO'),{
    muscle:'lats',equipment:'cable',secondaryMuscles:['bicepsShort','brachialis']
  });
  const profile=curatedMuscleProfile('Hip thrust');
  profile.secondaryMuscles.push('hamstrings');
  assert.deepEqual(curatedMuscleProfile('Hip thrust').secondaryMuscles,[]);
  assert.equal(curatedMuscleProfile('Press cualquiera'),null);
  assert.deepEqual(inferSecondaryMuscles('lats','Movimiento de espalda'),[]);
  assert.deepEqual(inferSecondaryMuscles('lats','Lat pulldown'),['bicepsShort','brachialis']);
});

test('agrupa subdivisiones y calcula series directas e indirectas', () => {
  const {muscleGroupId,muscleAssignments,groupFactors}=require('./engine.js');
  assert.equal(muscleGroupId('chestUpper'),'chest');
  assert.equal(muscleGroupId('chestMid'),'chest');
  assert.equal(muscleGroupId('adductors'),'adductors');
  assert.equal(muscleGroupId('hipFlexors'),'hipFlexors');
  assert.equal(muscleGroupId('neck'),'neck');
  assert.equal(muscleGroupId('unassigned'),'unassigned');
  assert.deepEqual(muscleAssignments('chestMid',['tricepsLateral','tricepsMedial']),[
    {id:'chestMid',factor:1},{id:'tricepsLateral',factor:0.5},{id:'tricepsMedial',factor:0.5}
  ]);
  assert.deepEqual(groupFactors(muscleAssignments('chestMid',['tricepsLateral','tricepsMedial'])),{chest:1,triceps:0.5});
  assert.deepEqual(groupFactors(muscleAssignments('lats',['bicepsShort','brachialis'])),{back:1,biceps:0.5});
});

test('compara días equivalentes y detecta tendencias sin semanas falsas', () => {
  const {comparableWeekRange,compareWeeklyTrend}=require('./engine.js');
  const app=fs.readFileSync('./app.js','utf8');
  assert.deepEqual(comparableWeekRange('2026-10-31',1),{start:'2026-10-19',end:'2026-10-24'});
  assert.equal(compareWeeklyTrend(5,[10,10]),'Carga a la baja');
  assert.equal(compareWeeklyTrend(10,[10]),'Carga estable');
  assert.equal(compareWeeklyTrend(10,[]),'Carga nueva');
  assert.match(app,/groupIds\.forEach\(function\(group\)\{[\s\S]*?weekCounts\[group\]\|\|0/);
  assert.match(app,/Semana actual:[\s\S]*?lunes a hoy/);
  assert.match(app,/ventana parcial con el promedio de las mismas fechas de las 4 semanas/);
});

test('el resumen del historial compara ventanas exactas y métricas acumuladas', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const {windowBounds,aggregate,trend}=require('./history.js');
  assert.deepEqual(windowBounds(7,'2026-10-31'),{
    start:'2026-10-25',end:'2026-10-31',previousStart:'2026-10-18',previousEnd:'2026-10-24'
  });
  assert.deepEqual(aggregate([
    {durationMs:60000,stats:{volume:120,effectiveSets:3}},
    {durationMs:120000,stats:{volume:80,effectiveSets:2}}
  ],session=>session.stats),{sessions:2,volume:200,effectiveSets:5,duration:180000});
  assert.equal(trend(6,4),'↑ 50% vs periodo anterior');
  assert.equal(trend(0,0),'Sin cambios previos');
  assert.match(source,/History\.windowBounds\(days,today\)/);
  assert.match(source,/History\.aggregate\(sessions,sessionStats\)/);
  assert.match(source,/History\.trend\(current,previous\)/);
  assert.match(source,/value="90"[\s\S]*Últimos 90 días/);
  assert.match(source,/id="history-summary"/);
  assert.match(source,/Comparación con los '\+S\.historyRange\+' días anteriores/);
});

test('crear una rutina desde historial conserva configuración y cuenta rondas unilaterales', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function routineItemsFromSession\(session,exerciseMap\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={
    SPECIAL_SET_TYPES:['backoff','dropset','restpause'],
    setType:set=>set.type||'normal',
    exerciseLoadStep:()=>2.5,
    warmupSettings:()=>({warmupMode:'auto',warmupStep:2.5,warmupPercents:[50]})
  };
  vm.runInNewContext(helper[0]+';globalThis.routineItemsForTest=routineItemsFromSession;',context);
  const session={entries:[
    {exId:'press',cfg:{min:6,max:10,inc:2,sets:3,efforts:[2,1,1]},sets:[
      {type:'warmup',w:20,r:8},{type:'normal',w:40,r:8},{type:'normal',w:40,r:8},{type:'normal',w:40,r:7},{type:'dropset',w:30,r:5}
    ]},
    {exId:'split',sets:[
      {type:'normal',pair:0,side:'left'},{type:'normal',pair:0,side:'right'},
      {type:'normal',pair:1,side:'left'},{type:'normal',pair:1,side:'right'},
      {type:'normal',pair:2,side:'right'}
    ]}
  ]};
  const items=JSON.parse(JSON.stringify(context.routineItemsForTest(session,{
    press:{sets:4,min:8,max:12,inc:2.5,unilateral:false},
    split:{sets:3,min:8,max:12,inc:2.5,unilateral:true}
  })));
  assert.equal(items.length,2);
  assert.deepEqual(items.map(item=>item.sets),[3,2]);
  assert.equal(items[0].warmupSets,1);
  assert.equal(items[0].min,6);
  assert.equal(items[0].inc,2);
  assert.deepEqual(items[0].specialSets,['dropset']);
  assert.deepEqual(items[0].setPlan.map(slot=>slot.type),['warmup','normal','normal','normal','dropset']);
  assert.equal(items[0].setPlan[1].progression,true);
  assert.equal(items[0].setPlan[4].stages,3);
  assert.equal(items[1].unilateral,true);
  assert.match(source,/data-act="session-make-routine"/);
  assert.match(source,/case 'session-make-routine':[\s\S]*?routineItemsFromSession/);
});

test('calcula peso corporal ponderado por ejercicio', () => {
  const {effectiveBodyweight}=require('./engine.js');
  assert.equal(effectiveBodyweight(80,0,67),53.6);
});

test('CSV unilateral mantiene su estado y las tendencias agrupan músculos', () => {
  const source=fs.readFileSync('./app.js','utf8');
  assert.match(source,/unilateral:!!exercise\.unilateral\|\|!!sourceEntry\.unilateral\|\|SobrecargaEngine\.isUnilateralEntry\(sourceEntry\)/);
  assert.match(source,/groupFactors\(muscleAssignments/);
  assert.match(source,/comparableWeekRange\(today,weekIndex\)/);
  assert.match(source,/indirectLabel\*0\.5/);
});

test('los objetivos personalizados permiten actualizar progreso y calculan el avance', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function goalProgress\(goal\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={S:{sessions:[]},personalRecords:()=>({}),exById:()=>null,iso:()=>''};
  vm.runInNewContext(helper[0]+';globalThis.goalProgressForTest=goalProgress;',context);
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.goalProgressForTest({type:'custom',current:25,target:100,start:0}))),
    {current:25,percent:25}
  );
  assert.match(source,/data-act="goal-update"/);
  assert.match(source,/currentGoal\.current=updatedGoalValue/);
  assert.match(source,/data-goal-field="current"/);
  assert.match(source,/Faltan '\+fmt\(isWeightGoal\?fromKg\(remaining\):remaining\)/);
  assert.match(source,/goalType==='weekly'\?'entrenos\/7 días'/);
});

test('el objetivo semanal cuenta hoy y los seis días anteriores', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const goal=source.match(/function goalProgress\(goal\)\{[\s\S]*?\n\}/);
  const bounds=source.match(/function historyWindowBounds\(days,today\)\{[\s\S]*?\n\}/);
  assert.ok(goal && bounds);
  const RealDate=Date;
  function FixedDate(){ return arguments.length ? new RealDate(...arguments) : new RealDate(2026,0,10); }
  const iso=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const context={
    Date:FixedDate,
    parseISO:value=>new RealDate(Number(value.slice(0,4)),Number(value.slice(5,7))-1,Number(value.slice(8,10))),
    iso,
    History:require('./history.js'),
    S:{sessions:['2026-01-10','2026-01-09','2026-01-07','2026-01-04','2026-01-03'].map(date=>({date}))},
    personalRecords:()=>({}),
    exById:()=>null
  };
  vm.runInNewContext(bounds[0]+';'+goal[0]+';globalThis.goalProgressForTest=goalProgress;',context);
  assert.equal(context.goalProgressForTest({type:'weekly',target:4}).current,4);
  assert.match(source,/var recentStart=historyWindowBounds\(7,iso\(new Date\(\)\)\)\.start/);
});

test('no confirma la importación CSV antes de persistir y gestiona fallos de migración y borrado', () => {
  const source=fs.readFileSync('./app.js','utf8');
  assert.match(source,/return Store\.saveProfileNow\(\)\.then\(persistSessions\)/);
  assert.match(source,/Migración local a Firebase fallida/);
  assert.match(source,/fallbackToLocal:function/);
  assert.match(source,/Los cambios se guardan en este navegador/);
  assert.match(source,/Store\.cloudGeneration\+\+/);
  assert.match(source,/function loadDemo\(\)[\s\S]*?return Store\.saveProfileNow\(\)\.then\(persistSessions\)/);
  assert.match(source,/Store\.syncToCloud\(\)\.then|return Store\.syncToCloud\(\);/);
  assert.match(source,/parseNumber/);
  assert.match(source,/No se pudo borrar el entreno:/);
  assert.match(source,/throw error;\s*\}\);\s*\},\s*replaceAll:/);
  assert.match(source,/SobrecargaStore\.createCloudDataStore/);
  assert.match(source,/cloudDataStore\.migrateLocalDataOnce\(localData\)/);
  assert.match(source,/cloudDataStore\.uploadPendingLocalSessions\(currentLocalData,remoteSessions\)/);
});

test('la migración local no resucita sesiones borradas al volver a abrir la cuenta', async () => {
  const values=new Map();
  const remote={profile:null,sessions:Object.create(null)};
  const localStorage={
    getItem:key=>values.has(key)?values.get(key):null,
    setItem:(key,value)=>values.set(key,value)
  };
  const ref={
    get:()=>Promise.resolve({exists:!!remote.profile}),
    set:value=>{remote.profile=JSON.parse(JSON.stringify(value));return Promise.resolve();}
  };
  const col={
    get:()=>Promise.resolve({empty:Object.keys(remote.sessions).length===0}),
    doc:id=>({set:value=>{remote.sessions[id]=JSON.parse(JSON.stringify(value));return Promise.resolve();}})
  };
  const cloudStore=createCloudDataStore({userId:'user-1',ref,col,storage:localStorage,clone:value=>JSON.parse(JSON.stringify(value)),stampSession:value=>value});
  const staleLocalData={
    profile:{settings:{mode:'rir'}},
    sessions:['A','B','C'].map(id=>({id}))
  };
  await cloudStore.migrateLocalDataOnce(staleLocalData);
  assert.deepEqual(Object.keys(remote.sessions).sort(),['A','B','C']);
  assert.equal(values.get('sobrecarga:migrated:user-1'),'1');
  delete remote.sessions.B;
  await cloudStore.migrateLocalDataOnce(staleLocalData);
  assert.deepEqual(Object.keys(remote.sessions).sort(),['A','C']);
  values.delete('sobrecarga:migrated:user-1');
  await cloudStore.migrateLocalDataOnce(staleLocalData);
  assert.deepEqual(Object.keys(remote.sessions).sort(),['A','C']);
});

test('las claves locales de cada cuenta están aisladas de las claves del navegador', () => {
  const {storageKeyForUser}=require('./store.js');
  assert.equal(storageKeyForUser('sobrecarga:data:v1',null),'sobrecarga:data:v1');
  assert.equal(storageKeyForUser('sobrecarga:data:v1','user/a'),'sobrecarga:data:v1:account:user%2Fa');
  assert.notEqual(storageKeyForUser('sobrecarga:data:v1','user-a'),storageKeyForUser('sobrecarga:data:v1','user-b'));

  const source=fs.readFileSync('./app.js','utf8');
  const scopeFunction=source.match(/function setStorageScope\(userId\)\{[\s\S]*?\n\}/);
  assert.ok(scopeFunction);
  const firebaseStart=source.slice(source.indexOf('startFirebase:function'));
  assert.ok(firebaseStart.indexOf('setStorageScope(user.uid);')<firebaseStart.indexOf('var localData=Store.readLocalData();'));
  const localStart=source.slice(source.indexOf('startLocal:function'));
  assert.ok(localStart.indexOf('setStorageScope(null);')<localStart.indexOf('Store.readLocalData();'));

  const context={
    SobrecargaStore:require('./store.js'),
    activeStorageUserId:null,storageScopeGeneration:0,
    LK_BASE:'sobrecarga:data:v1',DK_BASE:'sobrecarga:draft:v1',RTK_BASE:'sobrecarga:rest-timer:v1',
    AUTO_BACKUP_BASE_KEY:'sobrecarga:auto-backup:v1',BACKUP_EXPORT_BASE_KEY:'sobrecarga:backup-export:v1',
    LK:'sobrecarga:data:v1',DK:'sobrecarga:draft:v1',RTK:'sobrecarga:rest-timer:v1',RTOK:'sobrecarga:rest-timer:v1:owner',
    AUTO_BACKUP_KEY:'sobrecarga:auto-backup:v1',BACKUP_EXPORT_KEY:'sobrecarga:backup-export:v1',
    profTimer:null,profDirty:true,cloudDraftTimer:null,clearTimeout,
    defaultProfile:()=>({account:'empty'}),
    loadDraft:()=>({storageKey:context.DK,collapsedEntryIds:[]}),
    loadRestEnd:()=>null,loadRestOwner:()=>null,
    S:{profile:{account:'previous'},sessions:[{id:'previous'}],draft:{},collapsedEntries:new Set()}
  };
  vm.runInNewContext(scopeFunction[0]+';globalThis.switchScopeForTest=setStorageScope;',context);

  context.switchScopeForTest('user-a');
  assert.equal(context.LK,'sobrecarga:data:v1:account:user-a');
  assert.equal(context.DK,'sobrecarga:draft:v1:account:user-a');
  assert.equal(context.AUTO_BACKUP_KEY,'sobrecarga:auto-backup:v1:account:user-a');
  assert.equal(context.S.profile.account,'empty');
  assert.deepEqual(Array.from(context.S.sessions),[]);
  assert.equal(context.S.draft.storageKey,context.DK);
  context.S.sessions.push({id:'user-a-session'});

  context.switchScopeForTest('user-b');
  assert.equal(context.LK,'sobrecarga:data:v1:account:user-b');
  assert.deepEqual(Array.from(context.S.sessions),[]);
  assert.equal(context.S.draft.storageKey,context.DK);
  context.switchScopeForTest(null);
  assert.equal(context.LK,'sobrecarga:data:v1');
  assert.equal(context.DK,'sobrecarga:draft:v1');
});

test('sube sesiones locales posteriores a la última sincronización sin resucitar las anteriores borradas', async () => {
  const values=new Map([['sobrecarga:last-cloud-sync:user-1','200']]);
  const remote={A:{id:'A'}};
  const localStorage={
    getItem:key=>values.has(key)?values.get(key):null,
    setItem:(key,value)=>values.set(key,value)
  };
  const col={doc:id=>({set:value=>{remote[id]=JSON.parse(JSON.stringify(value));return Promise.resolve();}})};
  const cloudStore=createCloudDataStore({userId:'user-1',col,storage:localStorage,clone:value=>JSON.parse(JSON.stringify(value)),stampSession:value=>value});
  const localData={
    sessions:[
      {id:'A',updatedAt:100},
      {id:'B',updatedAt:150},
      {id:'C',updatedAt:250}
    ]
  };
  const result=await cloudStore.uploadPendingLocalSessions(localData,[remote.A]);
  assert.equal(result.count,1);
  assert.deepEqual(Object.keys(remote).sort(),['A','C']);
  assert.deepEqual(mergeCloudSessions(Object.values(remote),result.sessions.map(session=>Object.assign({},session,{updatedAt:300}))).map(session=>session.id).sort(),['A','C']);
  assert.equal(values.get('sobrecarga:last-cloud-sync:user-1')!=='200',true);
  delete remote.B;
  const afterDelete=await cloudStore.uploadPendingLocalSessions(localData,Object.values(remote));
  assert.equal(afterDelete.count,0);
  assert.equal(Object.prototype.hasOwnProperty.call(remote,'B'),false);
});

test('sincroniza la versión local más reciente del mismo entreno sin sobrescribir una versión remota posterior', async () => {
  const values=new Map([['sobrecarga:last-cloud-sync:user-conflict','200']]);
  const remote={
    localNewer:{id:'localNewer',updatedAt:250,notes:'versión remota anterior'},
    remoteNewer:{id:'remoteNewer',updatedAt:400,notes:'versión remota nueva'},
    unchanged:{id:'unchanged',updatedAt:150,notes:'sin cambios locales recientes'}
  };
  const col={doc:id=>({set:value=>{remote[id]=JSON.parse(JSON.stringify(value));return Promise.resolve();}})};
  const cloudStore=createCloudDataStore({
    userId:'user-conflict',
    col,
    storage:{getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,value)},
    clone:value=>JSON.parse(JSON.stringify(value)),
    stampSession:value=>value
  });
  const localData={sessions:[
    {id:'localNewer',updatedAt:300,notes:'edición local reciente'},
    {id:'remoteNewer',updatedAt:350,notes:'edición local obsoleta'},
    {id:'unchanged',updatedAt:150,notes:'copia local antigua'},
    {id:'newLocal',updatedAt:275,notes:'entreno local nuevo'}
  ]};

  const result=await cloudStore.uploadPendingLocalSessions(localData,Object.values(remote));
  assert.equal(result.count,2);
  assert.equal(remote.localNewer.notes,'edición local reciente');
  assert.equal(remote.remoteNewer.notes,'versión remota nueva');
  assert.equal(remote.unchanged.notes,'sin cambios locales recientes');
  assert.equal(remote.newLocal.notes,'entreno local nuevo');

  const merged=mergeCloudSessions(
    [{id:'same',updatedAt:500,notes:'remoto antiguo'},{id:'remoteWins',updatedAt:700,notes:'remoto más reciente'}],
    [{id:'same',updatedAt:600,notes:'local más reciente'},{id:'remoteWins',updatedAt:650,notes:'local obsoleto'},{id:'localOnly',updatedAt:400}]
  );
  assert.equal(merged.find(session=>session.id==='same').notes,'local más reciente');
  assert.equal(merged.find(session=>session.id==='remoteWins').notes,'remoto más reciente');
  assert.equal(merged.find(session=>session.id==='localOnly').updatedAt,400);
});

test('la primera cuenta puede subir entrenos locales ausentes aunque la migración ya se haya marcado', async () => {
  const uploaded=[];
  const col={doc:id=>({set:()=>{uploaded.push(id);return Promise.resolve();}})};
  const cloudStore=createCloudDataStore({userId:'user-2',col,storage:{getItem:()=>null,setItem:()=>{}},stampSession:value=>Object.assign({},value,{updatedAt:Number(value.updatedAt)||1})});
  const result=await cloudStore.uploadPendingLocalSessions({
    sessions:[{id:'P1',updatedAt:10},{id:'P2',updatedAt:20}]
  },[{id:'cloud-A'}]);
  assert.equal(result.count,2);
  assert.deepEqual(uploaded,['P1','P2']);
});

test('guarda el entreno localmente antes de un fallo offline y no avanza el marcador de sync', async () => {
  const values=new Map([['sobrecarga:last-cloud-sync:user-offline','100']]);
  const remote={};
  let online=false;
  const localStorage={
    getItem:key=>values.has(key)?values.get(key):null,
    setItem:(key,value)=>values.set(key,value)
  };
  const cloudStore=createCloudDataStore({
    userId:'user-offline',storage:localStorage,writeTimeoutMs:50,logger:{warn(){}},
    col:{doc:id=>({set:value=>{
      if(!online) return Promise.reject(new Error('offline'));
      remote[id]=JSON.parse(JSON.stringify(value));return Promise.resolve();
    }})}
  });
  const result=await cloudStore.saveSession({id:'C',updatedAt:200},{settings:{}},[]);
  assert.equal(result.synced,false);
  assert.equal(result.sessions.length,1);
  assert.equal(JSON.parse(values.get('sobrecarga:data:v1')).sessions[0].id,'C');
  assert.equal(values.get('sobrecarga:last-cloud-sync:user-offline'),'100');
  online=true;
  const pending=await cloudStore.uploadPendingLocalSessions(JSON.parse(values.get('sobrecarga:data:v1')),[]);
  assert.equal(pending.count,1);
  assert.equal(remote.C.id,'C');
  assert.equal(values.get('sobrecarga:last-cloud-sync:user-offline')!=='100',true);
});

test('la migración fallida no se marca como completada y puede reintentarse', async () => {
  const values=new Map();
  const localStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};
  let shouldFail=true;
  const col={
    get:()=>Promise.resolve({empty:true}),
    doc:()=>({set:()=>shouldFail?Promise.reject(new Error('offline')):Promise.resolve()})
  };
  const ref={get:()=>Promise.resolve({exists:false}),set:()=>Promise.resolve()};
  const cloudStore=createCloudDataStore({userId:'retry',ref,col,storage:localStorage});
  const data={profile:{settings:{}},sessions:[{id:'P1'}]};
  await assert.rejects(cloudStore.migrateLocalDataOnce(data),/offline/);
  assert.equal(values.has('sobrecarga:migrated:retry'),false);
  shouldFail=false;
  await cloudStore.migrateLocalDataOnce(data);
  assert.equal(values.get('sobrecarga:migrated:retry'),'1');
});

test('restaurar un respaldo combina datos y conserva los actuales ante IDs duplicados', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const settings=fs.readFileSync('./settings.js','utf8');
  const cloudStoreSource=fs.readFileSync('./store.js','utf8');
  const helper=source.match(/function mergeBackupData\([\s\S]*?\n\}/);
  assert.ok(helper);
  const context={clone:value=>JSON.parse(JSON.stringify(value))};
  vm.runInNewContext(helper[0]+';globalThis.mergeBackupDataForTest=mergeBackupData;',context);
  const currentProfile={
    settings:{mode:'rpe',loadingTools:[{id:'bar-current',name:'Barra actual',type:'bar',baseWeight:20,plates:[10],plateProfileId:'plates-current'}],plateProfiles:[{id:'plates-current',name:'Discos actuales',plates:[10]}]},
    exercises:{same:{name:'Ejercicio actual'}},
    routines:{current:{name:'Rutina actual'}},
    programs:{},goals:{},
    recoveryRatings:{chest:{level:1,date:'2026-10-30'}},
    measurements:[{id:'current',values:{weight:80}},{id:'shared',values:{weight:81}}]
  };
  const backupProfile={
    settings:{mode:'rir',loadingTools:[{id:'machine-backup',name:'Máquina respaldo',type:'independent',baseWeight:0,plates:[5],plateProfileId:'plates-backup'}],plateProfiles:[{id:'plates-backup',name:'Discos respaldo',plates:[5]}]},
    exercises:{same:{name:'Ejercicio del respaldo'},added:{name:'Ejercicio nuevo'}},
    routines:{current:{name:'Rutina antigua'},added:{name:'Rutina nueva'}},
    programs:{added:{name:'Programa nuevo'}},goals:{},
    recoveryRatings:{chest:{level:3,date:'2026-10-31'},back:{level:2,date:'2026-10-31'}},
    measurements:[{id:'shared',values:{weight:70}},{id:'backup',values:{weight:79}}]
  };
  const currentSessions=[{id:'same',notes:'nube'},{id:'keep',notes:'actual'}];
  const backupSessions=[{id:'same',notes:'respaldo antiguo'},{id:'new',notes:'respaldo nuevo'}];
  const merged=context.mergeBackupDataForTest(currentProfile,currentSessions,backupProfile,backupSessions);
  assert.equal(merged.profile.settings.mode,'rpe');
  assert.deepEqual(Array.from(merged.profile.settings.plateProfiles,profile=>profile.id),['plates-current','plates-backup']);
  assert.deepEqual(Array.from(merged.profile.settings.loadingTools,tool=>tool.id),['bar-current','machine-backup']);
  assert.equal(merged.profile.settings.loadingTools[1].plateProfileId,'plates-backup');
  assert.equal(merged.profile.exercises.same.name,'Ejercicio actual');
  assert.equal(merged.profile.exercises.added.name,'Ejercicio nuevo');
  assert.equal(merged.profile.routines.current.name,'Rutina actual');
  assert.equal(merged.profile.routines.added.name,'Rutina nueva');
  assert.equal(merged.profile.recoveryRatings.chest.level,1);
  assert.equal(merged.profile.recoveryRatings.back.level,2);
  assert.deepEqual(Array.from(merged.profile.measurements,m=>m.id),['current','shared','backup']);
  assert.deepEqual(Array.from(merged.sessions,m=>m.id),['same','keep','new']);
  assert.equal(merged.sessions[0].notes,'nube');
  const fresh=context.mergeBackupDataForTest(
    {settings:{mode:'rir'},exercises:{},routines:{},programs:{},goals:{},measurements:[]},
    [],
    backupProfile,
    backupSessions
  );
  assert.equal(fresh.profile.exercises.added.name,'Ejercicio nuevo');
  assert.equal(fresh.profile.settings.plateProfiles[0].id,'plates-backup');
  assert.deepEqual(Array.from(fresh.sessions,m=>m.id),['same','new']);
  assert.match(source,/function restoreBackup\(\)[\s\S]*?mergeBackupData\(S\.profile,S\.sessions/);
  assert.match(source,/function restoreAutoBackup\(\)[\s\S]*?mergeBackupData\(S\.profile,S\.sessions/);
  assert.match(settings,/var syncLabel=state\.cloudSyncing\?'Sincronizando…':state\.syncUnavailable\?'Reintentar conexión'/);
  assert.match(source,/if\(!S\.ready \|\| S\.syncUnavailable \|\| S\.kind!==?'cloud'\)\{[\s\S]*?no se subieron datos/);
  assert.match(source,/if\(!S\.ready \|\| S\.syncUnavailable \|\| S\.kind!=='cloud'\)\{\s*return Promise\.reject/);
  assert.match(source,/gotProfile && gotSessions && gotDraft/);
  assert.match(source,/No se pudo comprobar el entreno en curso de la cuenta/);
  assert.match(cloudStoreSource,/ref\.get\(\{source:'server'\}\)/);
  assert.match(cloudStoreSource,/col\.get\(\{source:'server'\}\)/);
  assert.match(source,/Store\.ref\.onSnapshot\(\{includeMetadataChanges:true\}/);
  assert.match(source,/Store\.col\.onSnapshot\(\{includeMetadataChanges:true\}/);
  assert.match(source,/if\(!snap\.metadata \|\| snap\.metadata\.fromCache\) return;/);
  assert.match(source,/doc\('draft'\)\.get\(\{source:'server'\}\)/);
  assert.match(source,/readLocalDataSnapshot\(\)\|\|localData/);
  assert.match(source,/SobrecargaStore\.mergeCloudSessions/);
  assert.match(source,/S\.kind==='cloud' && S\.ready && !S\.syncUnavailable/);
  assert.match(settings,/Cargando y verificando los datos de la cuenta/);
  assert.doesNotMatch(source.match(/function restoreBackup\(\)[\s\S]*?\n\}/)[0],/blankDraft\(\)/);
});

test('la interfaz configura equipo cargable y diferencia peso por brazo del total', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const settings=fs.readFileSync('./settings.js','utf8');
  assert.match(source,/function loadToolSettingsHtml\(\)/);
  assert.match(source,/Barras y máquinas cargables/);
  assert.match(source,/function plateProfileSettingsHtml\(\)/);
  assert.match(source,/data-plate-profile="plates"/);
  assert.match(source,/data-load-tool="plateProfile"/);
  assert.match(source,/data-act="load-tool-share"/);
  assert.match(source,/if\(oldProfile\) tool\.plates=clone\(oldProfile\.plates\)/);
  assert.match(source,/tool\.plates=clone\(removePlateProfile\.plates\)/);
  assert.match(source,/plateProfileId===removePlateProfileId/);
  assert.match(source,/data-load-tool="plates"/);
  assert.match(source,/data-load-tool="category"/);
  assert.match(source,/Categoría \(opcional\)/);
  assert.match(source,/Mecánica de carga/);
  assert.match(source,/return Settings\.render\(/);
  assert.match(settings,/helpers\.loadToolSettingsHtml\(\)/);
  assert.match(source,/baseWeight:null,plates:\[\]/);
  assert.match(source,/typeof tool\.baseWeight==='number'&&Number\.isFinite\(tool\.baseWeight\)&&tool\.plates\.length>0/);
  assert.match(source,/No se asumirá un peso estándar/);
  assert.match(source,/data-act="configure-load-tools"/);
  assert.match(source,/Configuración pendiente:/);
  assert.match(source,/function onInput\(ev\)\{[\s\S]*?if\(t\.dataset\.plateProfile!==undefined\)[\s\S]*?inputProfile\.plates=typedPlates;Store\.saveProfile\(\)/);
  assert.match(source,/if\(t\.dataset\.plateProfile!==undefined\)\{[\s\S]*?S\.loadingCalc=null;Store\.saveProfile\(\);return;/);
  assert.match(source,/return out \+ '<\/div>' \+ workoutCalculatorSheetHtml\(\)/);
  assert.match(source,/calculatorResult\.scrollIntoView\(\{block:'nearest'\}\)/);
  assert.match(source,/tool\.category===undefined\|\|\(typeof tool\.category==='string'/);
  assert.match(source,/function onInput\(ev\)[\s\S]*?if\(t\.dataset\.loadTool!==undefined\)[\s\S]*?inputTool\.plates=inputPlates;Store\.saveProfile\(\)/);
  assert.match(source,/function loadingCalculatorHtml\(ex\)/);
  assert.match(source,/Peso objetivo por brazo/);
  assert.match(source,/data-act="load-tool-copy"/);
  assert.match(source,/usa el mismo perfil de discos/);
  assert.match(source,/ambos brazos: '\+weightText\(option\.totalKg\)\+' total/);
  assert.match(source,/calculatePlateLoad\(selectedTool,targetKg\)/);
  assert.match(source,/saveProfile:function\(\)\{[\s\S]*?Store\.saveLocal\(\);[\s\S]*?profDirty = true/);
});

test('los perfiles compartidos alimentan las calculadoras vinculadas y se conserva la lista propia al desvincular', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const profileHelper=source.match(/function plateProfiles\(\)\{[\s\S]*?\n\}/);
  const toolsHelper=source.match(/function loadToolProfiles\(\)\{[\s\S]*?\n\}/);
  const parser=source.match(/function parsePlateWeights\(value\)\{[\s\S]*?\n\}/);
  assert.ok(profileHelper&&toolsHelper&&parser);
  const context={
    S:{profile:{settings:{
      plateProfiles:[{id:'shared',name:'Discos olimpicos',plates:[20,10,5]}],
      loadingTools:[
        {id:'bar',name:'Barra',category:'Prensa',type:'bar',baseWeight:20,plates:[2.5],plateProfileId:'shared'},
        {id:'machine',name:'Maquina',type:'independent',baseWeight:0,plates:[1.25]}
      ]
    }}},
    toKg:value=>Number(String(value).replace(',','.'))
  };
  vm.runInNewContext(profileHelper[0]+';'+toolsHelper[0]+';'+parser[0]+
    ';globalThis.toolsForTest=loadToolProfiles;globalThis.parsePlatesForTest=parsePlateWeights;',context);
  const tools=context.toolsForTest();
  assert.deepEqual(Array.from(tools[0].plates),[20,10,5]);
  assert.equal(tools[0].category,'Prensa');
  assert.deepEqual(Array.from(tools[1].plates),[1.25]);
  assert.deepEqual(Array.from(context.parsePlatesForTest('20; 10; 2,5')), [20,10,2.5]);
  assert.equal(context.parsePlatesForTest('0; 5'),null);
});

test('la biblioteca resume rutinas y muestra la última actividad de sus ejercicios', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const library=fs.readFileSync('./library.js','utf8');
  const routineViews=fs.readFileSync('./routine-views.js','utf8');
  const readme=fs.readFileSync('./README.md','utf8');
  assert.match(app,/function routineSummary\(routine\)/);
  assert.match(app,/return Library\.render\(S,/);
  assert.match(library,/summary\.workingSets\+' series/);
  assert.match(library,/A-Z · Orden alfabético/);
  assert.match(library,/class="routine-card-volume"/);
  assert.match(fs.readFileSync('./index.html','utf8'),/library\.js\?v=__BUILD_ID__/);
  assert.match(fs.readFileSync('./styles.css','utf8'),/\.routine-card-volume\{[^}]*border-radius:999px/);
  assert.match(app,/function routineExerciseHistory\(exId\)/);
  assert.match(app,/Último registro: '\+dFmt\(latest\.date\)/);
  assert.match(app,/return RoutineViews\.routineDetail\(S,routine/);
  assert.match(app,/return RoutineViews\.programEditor\(S/);
  assert.match(app,/return RoutineViews\.routineEditor\(S/);
  assert.match(app,/var RoutineViews = SobrecargaRoutineViews/);
  assert.match(routineViews,/function routineDetail\(state,routine,helpers\)/);
  assert.match(fs.readFileSync('./index.html','utf8'),/routine-views\.js\?v=__BUILD_ID__/);
  assert.match(fs.readFileSync('./sw.js','utf8'),/routine-views\.js/);
  assert.match(readme,/Las tarjetas de \*\*Rutinas\*\* resumen sus series planificadas/);
});

test('Hoy mantiene el detalle reciente y recomienda la rutina del programa activo', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const library=fs.readFileSync('./library.js','utf8');
  const routineViews=fs.readFileSync('./routine-views.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  assert.match(app,/function recentSessionDetailsHtml\(session\)[\s\S]*?setsText\(entry\.sets,true\)[\s\S]*?Próximo objetivo/);
  assert.match(app,/function activeTrainingPlanHtml\(\)[\s\S]*?Programa activo/);
  assert.match(app,/recentSessionDetailsHtml\(latest\)/);
  assert.match(library,/data-act="program-order-save"/);
  assert.match(library,/data-act="program-routine-move"/);
  assert.match(library,/data-act="program-activate"/);
  assert.match(routineViews,/data-act="routine-activate"/);
  assert.match(app,/session\.programId=S\.draft\.programId/);
  assert.match(app,/programId:r\.programId && S\.profile\.programs\[r\.programId\] \? r\.programId : null/);
  assert.match(app,/Engine\.orderedProgramRoutines\(program,routines\)/);
  assert.match(app,/Engine\.programRecommendation\(program,routines,S\.sessions\)/);
  assert.match(library,/helpers\.engine\.programRoutineOrderConfigured\(activeProgram,routines\)/);
  assert.match(app,/activeProgramId/);
  assert.match(app,/data-active-plan/);
  assert.match(app,/data-act="plan-deactivate"/);
  assert.match(app,/data-act="rut-start".*Siguiente · empezar/);
  assert.match(app,/if\(t\.dataset\.activePlan!==undefined\)/);
  assert.match(styles,/\.home-recent-details>summary\{[^}]*min-height:44px/);
  assert.match(styles,/\.home-next-routine\{/);
  assert.match(styles,/\.home-plan-controls>summary\{[^}]*min-height:44px/);

  const routines=[
    {id:'a',name:'Día A',programId:'p'},
    {id:'b',name:'Día B',programId:'p'},
    {id:'c',name:'Día C',programId:'p'},
    {id:'other',name:'Otra rutina',programId:'other'}
  ];
  const program={id:'p',routineOrder:['b','c','a']};
  const ordered=['b','c','a'];
  assert.equal(Engine.programRoutineOrderConfigured(program,routines),true);
  assert.deepEqual(Engine.orderedProgramRoutines(program,routines).map(routine=>routine.id),ordered);
  assert.equal(Engine.programRecommendation(program,routines,[]).routine.id,'b');
  assert.equal(Engine.programRecommendation(program,routines,[
    {id:'a1',date:'2026-01-01',ts:1,programId:'p',routineId:'b'},
    {id:'other',date:'2026-01-05',ts:5,programId:'other',routineId:'other'},
    {id:'legacy',date:'2026-01-06',ts:6,routineId:'c'},
    {id:'p2',date:'2026-01-02',ts:2,programId:'p',routineId:'c'}
  ]).routine.id,'a');
  assert.equal(Engine.programRecommendation(program,routines,[
    {id:'a1',date:'2026-01-01',ts:1,programId:'p',routineId:'b'}
  ]).routine.id,'c');
  assert.equal(Engine.programRecommendation({id:'p'},routines,[]),null);
  assert.deepEqual(routines.map(routine=>routine.id),['a','b','c','other']);
});

test('la lista de progreso de ejercicios se renderiza desde su módulo', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const exerciseList=fs.readFileSync('./exercise-list.js','utf8');
  assert.match(app,/return ExerciseList\.render\(S,/);
  assert.match(app,/var ExerciseList = SobrecargaExerciseList/);
  assert.match(exerciseList,/class="card exercise-progress-card"/);
  assert.match(exerciseList,/class="detail-page exercise-detail-page"/);
  assert.match(exerciseList,/data-act="exercise-open"/);
  assert.match(exerciseList,/data-act="exercise-back"/);
  assert.match(fs.readFileSync('./index.html','utf8'),/exercise-list\.js\?v=__BUILD_ID__/);
  assert.match(fs.readFileSync('./sw.js','utf8'),/exercise-list\.js/);
});

test('los fallos de guardado local y persistencia de sesión no se silencian', () => {
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(app,/if\(!savedLocally\) console\.warn\('El perfil no pudo guardarse localmente/);
  assert.match(app,/setPersistence\(firebase\.auth\.Auth\.Persistence\.LOCAL\)\.catch\(function\(error\)/);
  assert.match(app,/No se pudo mantener la sesión de Firebase entre visitas/);
});

test('las recomendaciones muestran el motivo y el resultado solo al desplegar el detalle', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const goal=app.match(/function goalHtml\(ex(?:, planned)?\)\{[\s\S]*?\n\}/);
  const live=app.match(/function liveHtml\(ei\)\{[\s\S]*?\n\}/);
  assert.ok(goal&&live);
  assert.match(goal[0],/<details class="goal-more"><summary>Ver motivo<\/summary>/);
  assert.match(goal[0],/Último entreno/);
  assert.match(goal[0],/p\.detail/);
  assert.match(live[0],/<details class="goal-more"><summary>Ver motivo<\/summary>/);
  assert.match(live[0],/Resultado de hoy:/);
  assert.match(live[0],/a\.detail/);
  assert.match(app,/function progressionMathHtml\(ex, result\)/);
  assert.match(app,/Salto deseado:/);
  assert.match(app,/result\.W/);
  assert.match(app,/result\.progressTarget/);
  assert.match(app,/data-hc="progressionMode"/);
  assert.match(app,/f\('maxProgressIncrease'/);
  assert.match(app,/data-cfg="progressionMode"/);
  assert.match(app,/f\('maxProgressIncrease'/);
  assert.match(app,/data-plan-field="type"/);
  assert.match(app,/data-plan-field="progression"/);
  assert.match(app,/data-plan-field="reductionPercent"/);
  assert.match(app,/function planSetRows/);
  assert.match(app,/function setPlanFromRows/);
  assert.match(app,/setPlan:setPlanFor\(it\)/);
});

test('la sugerencia de semana liviana es prudente, manual y descarta datos de ejemplo',()=>{
  const app=fs.readFileSync('./app.js','utf8');
  const recovery=app.match(/function recoveryWeekSuggestionHtml\(\)\{[\s\S]*?\n\}/);
  assert.ok(recovery);
  assert.match(recovery[0],/session\.demo/);
  assert.match(recovery[0],/cutoffDate/);
  assert.match(recovery[0],/status==='bajar'/);
  assert.match(recovery[0],/data-act="deload-dismiss"/);
  assert.match(recovery[0],/no cambia tus rutinas ni tus datos/);
  assert.match(app,/case 'deload-dismiss':/);
});

test('la explicación visible muestra el salto desde la carga actual',()=>{
  const app=fs.readFileSync('./app.js','utf8');
  const helper=app.match(/function progressionMathHtml\(ex, result\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={
    Number,
    weightText:value=>Number(value)+' kg',
    exerciseLoadStep:exercise=>Number(exercise.loadStep),
    esc:String
  };
  vm.runInNewContext(helper[0]+';globalThis.progressionMathForTest=progressionMathHtml;',context);
  const html=context.progressionMathForTest({inc:7,loadStep:7},{W:79,progressIncrease:7,progressTarget:86});
  assert.match(html,/Salto deseado: 7 kg/);
  assert.match(html,/disponible en el equipo: cada 7 kg/);
  assert.match(html,/79 kg \+ 7 kg = 86 kg/);
});

test('el entrenamiento muestra un resumen y abre la calculadora contextual en una hoja inferior', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  assert.match(app,/function workoutTotals\(\)/);
  assert.match(app,/function workoutOverviewHtml\(\)/);
  assert.match(app,/id="workout-volume"/);
  assert.match(app,/data-act="open-loading-calculator"/);
  assert.match(app,/calculatorTargetForEntry\(calculatorEntry,calculatorRowIndex\)/);
  assert.match(app,/function plateStackHtml\(plates,sideLabel\)/);
  assert.match(app,/data-act="loading-target-step"/);
  assert.match(app,/data-loading-row/);
  assert.match(app,/data-act="prepare-loading-apply"/);
  assert.match(app,/data-act="confirm-loading-apply"/);
  assert.match(app,/confirmedSides\.right\.w=String\(confirmedPending\.weightKg\)/);
  assert.match(styles,/\.plate-visual\{/);
  assert.match(app,/function workoutCalculatorSheetHtml\(\)/);
  assert.match(app,/data-workout-summary-heading/);
  assert.match(app,/summaryHeading\.focus\(\{preventScroll:true\}\)/);
  assert.match(app,/data-home-start/);
  assert.match(app,/case 'dismiss-saved':[\s\S]*?homeStart\.focus\(\)/);
  assert.match(app,/function focusSetControl\(ei,ri\)/);
  assert.match(app,/focusSetControl\(ei,ri\)/);
  assert.match(app,/role="dialog" aria-modal="true"/);
  assert.match(app,/data-act="close-loading-calculator"/);
  assert.match(app,/if\(ev\.key==='Escape'&&S\.loadingCalc&&S\.loadingCalc\.open\)/);
  assert.match(app,/document\.body\.classList\.toggle\('is-workout-active'/);
  assert.match(styles,/body\.is-workout-active\{/);
  assert.match(styles,/\.loading-sheet\{position:relative/);
});

test('la duración humana no muestra cero minutos en entrenos de menos de un minuto', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function humanDuration\(ms\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={Math,Number};
  vm.runInNewContext(helper[0]+';globalThis.durationForTest=humanDuration;',context);
  assert.equal(context.durationForTest(0),'0 min');
  assert.equal(context.durationForTest(1),'1 s');
  assert.equal(context.durationForTest(25000),'25 s');
  assert.equal(context.durationForTest(59999),'59 s');
  assert.equal(context.durationForTest(60000),'1 min');
  assert.equal(context.durationForTest(3660000),'1 h 1 min');
});

test('la interfaz de entrenamiento e historial expone ayudas rápidas y filtros', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const exerciseList=fs.readFileSync('./exercise-list.js','utf8');
  const settings=fs.readFileSync('./settings.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  assert.match(app,/data-act="repeat-set"/);
  assert.match(app,/data-act="finish-set"/);
  assert.match(app,/<label class="set-input"><span>Peso · /);
  assert.match(app,/<label class="set-input"><span>Reps<\/span>/);
  assert.match(app,/<label class="set-type-label"><span>Tipo de serie<\/span>/);
  assert.match(styles,/.set-input>span/);
  assert.match(styles,/\.set-fields\{[^}]*gap:var\(--space-1\)/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.set \.in\{height:50px;font-size:var\(--text-lg\)\}/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.set>\.icon\{width:40px;height:44px\}/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.set-finish,\.set-finish-done\{min-height:48px\}/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.set-unilateral \.side-label\{grid-column:1\/-1/);
  assert.match(styles,/@media \(max-width:520px\)\{[\s\S]*?\.workout-screen \.set \.set-fields \.set-input \.in\{height:50px;font-size:var\(--text-lg\)\}/);
  assert.match(styles,/@media \(max-width:380px\)\{[\s\S]*?\.set:not\(\.set-unilateral\) \.set-fields\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles,/@media \(max-width:380px\)\{[\s\S]*?\.set-unilateral \.side-inputs>\.set-input:first-of-type\{grid-column:1\/-1\}/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.history-actions \.btn\{min-width:0;min-height:48px/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.library-card-actions \.btn\{min-height:44px\}/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.library-card:not\(\.create-card\)\{flex-wrap:wrap/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.workout-card-tools \.mini\{width:44px;height:44px\}/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?select\[data-it="warmupMode"\]/);
  assert.match(app,/class="card history-session-card"/);
  assert.match(app,/class="row history-actions"/);
  assert.match(app,/function historyEmptyHtml\(\)[\s\S]*?data-act="history-reset"/);
  assert.match(app,/case 'history-reset': S\.historyQuery=''; S\.historyRange='all'; render\(\); break;/);
  assert.match(styles,/\.history-empty\{[^}]*text-align:center/);
  assert.match(settings,/class="row settings-data-actions"/);
  assert.match(styles,/\.profile-nav\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(app,/return ExerciseList\.render\(S,/);
  assert.match(exerciseList,/class="detail-page exercise-detail-page"/);
  assert.match(exerciseList,/Ver progreso y editar reglas/);
  assert.match(styles,/\.exercise-expand-icon\{[^}]*transition:transform/);
  assert.deepEqual(Array.from(styles.matchAll(/--text-(?:xs|base|lg|xl):([^;]+);/g),match=>match[1]),['13px','16px','24px','48px']);
  assert.doesNotMatch(styles,/(?<![-\w])font(?:-size)?\s*:[^;}]*\d+(?:\.\d+)?(?:px|rem)/);
  assert.match(styles,/body::before\{[\s\S]*?position:fixed;inset:0;z-index:-1/);
  assert.match(styles,/backdrop-filter:blur\(16px\)/);
  assert.match(styles,/\.rest-timer strong\{font-size:var\(--text-xl\)/);
  assert.match(styles,/@media \(max-width:520px\)[\s\S]*?\.history-actions\{display:grid/);
  assert.match(app,/case 'finish-set':[\s\S]*?startRest\(finishRestSeconds, finishRow\.restToken\)/);
  assert.match(app,/set-finish-done/);
  assert.match(app,/data-act="toggle-entry"/);
  assert.match(app,/completedSets \+ '\/' \+ targetSets/);
  assert.match(app,/finishControl\.replaceWith\(finishButton\)/);
  const inputHandler=app.match(/function onInput\(ev\)\{([\s\S]*?)\n\}\nfunction onChange/);
  assert.ok(inputHandler);
  assert.doesNotMatch(inputHandler[1],/delete row\.restTriggered/);
  assert.match(app,/case 'undo-finish-set':[\s\S]*?cancelRestForRow\(undoRow\)/);
  assert.match(app,/localStorage\.setItem\(RTOK, S\.restOwner\)/);
  assert.match(app,/restOwner=S\.restOwner \|\| null/);
  assert.match(app,/remoteDraft\.restOwner==='string'/);
  assert.match(app,/function restoreRestAfterUndo\(rows, state\)/);
  assert.match(app,/restoreRestAfterUndo\(removedEntry\.rows, removedEntryRestState\)/);
  assert.match(app,/restoreRestAfterUndo\(\[removedRow\], removedSetRestState\)/);
  assert.match(app,/collapsedEntryIds:\[\]/);
  assert.match(app,/S\.draft\.collapsedEntryIds=Array\.from\(S\.collapsedEntries\)/);
  assert.match(app,/function syncCollapsedEntries\(\)/);
  assert.doesNotMatch(app,/toast\('Serie terminada · descanso iniciado'\)/);
  assert.match(app,/function onWorkoutKeydown/);
  assert.match(app,/section\.card\[data-ei\] input\[data-f\]/);
  assert.match(app,/if\(!next\)\{ ev\.target\.blur\(\); return; \}/);
  assert.match(app,/enterkeyhint="next"/);
  assert.match(app,/id="draft-save-status"/);
  assert.match(app,/data-history-search/);
  assert.match(app,/data-history-range/);
  assert.match(app,/Cómo se calcula el volumen y el esfuerzo/);
  assert.ok(styles.includes('.workout-finish{position:sticky'));
  assert.ok(styles.includes('padding-bottom:calc(124px'));
});

test('el editor del historial mantiene avance, plegado y estado de series', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  const readme=fs.readFileSync('./README.md','utf8');
  assert.match(app,/function linkSessionRoutine\(session,routineId,routines\)/);
  assert.match(app,/data-session-routine-link/);
  assert.match(app,/if\(t\.dataset\.sessionRoutineLink!==undefined\)/);
  assert.match(app,/La app no asigna entrenos antiguos automáticamente/);
  assert.match(app,/function prepareSessionForEdit\(session\)/);
  assert.match(app,/function sessionEditProgressText\(entry, exercise\)/);
  assert.match(app,/data-act="session-toggle-entry"/);
  assert.match(app,/case 'session-finish-set':[\s\S]*?setSessionEditDone\(finishEditEntry,finishEditSet,markDone/);
  assert.match(app,/function saveSessionEdit\(\)[\s\S]*?delete set\.editorDone/);
  assert.match(app,/function onInput\(ev\)\{[\s\S]*?setSessionEditDone\(entry,set,false/);
  assert.match(app,/updateSessionEditFinishControls\(\+t\.dataset\.entry,\+t\.dataset\.set\)/);
  assert.ok(styles.includes('.session-entry-edit .session-set-edit .set-finish'));
  assert.match(readme,/Al \*\*editar un entrenamiento del historial\*\*[\s\S]*?no inicia un descanso/);

  const helper=app.match(/function linkSessionRoutine\(session,routineId,routines\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={};
  vm.runInNewContext(helper[0]+';globalThis.link=linkSessionRoutine;',context);
  const routines=[{id:'standalone',name:'Libre'},{id:'r-a',name:'Día A',programId:'p-a'}];
  const session={routineId:'old',routineName:'Entreno anterior',programId:'old-program'};
  assert.equal(context.link(session,'r-a',routines),true);
  assert.deepEqual(JSON.parse(JSON.stringify(session)),{routineId:'r-a',routineName:'Día A',programId:'p-a'});
  assert.equal(context.link(session,'standalone',routines),true);
  assert.deepEqual(JSON.parse(JSON.stringify(session)),{routineId:'standalone',routineName:'Libre'});
  assert.equal(context.link(session,'missing',routines),false);
  assert.deepEqual(JSON.parse(JSON.stringify(session)),{routineId:'standalone',routineName:'Libre'});
  assert.equal(context.link(session,'',routines),true);
  assert.deepEqual(JSON.parse(JSON.stringify(session)),{});
});

test('el error de renderizado muestra sus detalles técnicos sin alterar los datos', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  assert.match(app,/var errorDetails=error && \(error\.stack \|\| error\.message\)/);
  assert.match(app,/<details class="render-error-details"><summary>Detalles técnicos<\/summary><pre>' \+ esc\(errorDetails\)/);
  assert.ok(styles.includes('.render-error-details pre{'));
});

test('la app mantiene el parseo numérico si backup.js está desactualizado', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const parser=source.match(/var num = [\s\S]*?\n    };/);
  const limits=source.match(/var MAX_WEIGHT_KG = \d+;\nvar MAX_REPS = \d+;/);
  const validWeight=source.match(/var validWeight = function\(v\)\{[^\n]*\};/);
  const validReps=source.match(/var validReps = function\(v\)\{[^\n]*\};/);
  assert.ok(parser && limits && validWeight && validReps);
  const context={SobrecargaBackup:{}};
  vm.runInNewContext(limits[0]+';'+parser[0]+';'+validWeight[0]+';'+validReps[0]+';globalThis.parseNumberForTest=num;globalThis.validWeightForTest=validWeight;globalThis.validRepsForTest=validReps;',context);
  assert.equal(context.parseNumberForTest('62,5'),62.5);
  assert.equal(context.parseNumberForTest(''),null);
  assert.equal(context.parseNumberForTest('62 kg'),null);
  assert.equal(context.validWeightForTest('0'),true);
  assert.equal(context.validWeightForTest('-1'),false);
  assert.equal(context.validWeightForTest('1000'),true);
  assert.equal(context.validWeightForTest('1000.01'),false);
  assert.equal(context.validRepsForTest('500'),true);
  assert.equal(context.validRepsForTest('501'),false);
});

test('los gráficos limitan marcas y filtran valores no finitos', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const chart=source.match(/function niceStep\(raw\)\{[\s\S]*?\n\}\nfunction chartSvg\(pts, unit\)\{[\s\S]*?\n\}/);
  assert.ok(chart);
  const context={
    Number,Math,
    document:{documentElement:{clientWidth:400}},
    fmt:value=>String(Math.round(value*100)/100),
    fmt1:value=>String(Math.round(value*10)/10),
    esc:value=>String(value)
  };
  vm.runInNewContext(chart[0]+';globalThis.chartSvgForTest=chartSvg;globalThis.niceStepForTest=niceStep;',context);
  assert.equal(context.niceStepForTest(2100),2500);
  const ordinary=context.chartSvgForTest([{label:'A',y:4000},{label:'B',y:10000}],'kg·reps');
  assert.equal((ordinary.match(/stroke="var\(--line\)"/g)||[]).length,3);
  const huge=context.chartSvgForTest([{label:'A',y:99999999},{label:'B',y:100000000},{label:'invalid',y:Infinity}],'kg');
  assert.ok((huge.match(/stroke="var\(--line\)"/g)||[]).length<=12);
  assert.ok(huge.length<10000);
});

test('el selector de unidad convierte valores de entrada a kg sin reescribir datos', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const settings=fs.readFileSync('./settings.js','utf8');
  const helpers=source.match(/var KG_PER_LB = [\s\S]*?function volumeInCurrentUnit\(value\)\{[^\n]*\}/);
  assert.ok(helpers);
  const context={
    S:{profile:{settings:{weightUnit:'lb'}}},
    num:value=>value===''?null:Number(String(value).replace(',','.')),
    fmt:value=>(Math.round(value*100)/100).toString().replace('.',',')
  };
  vm.runInNewContext(helpers[0]+';globalThis.toKgForTest=toKg;globalThis.fromKgForTest=fromKg;globalThis.weightTextForTest=weightText;globalThis.volumeInCurrentUnitForTest=volumeInCurrentUnit;',context);
  assert.equal(context.toKgForTest('135,58'),61.4981);
  assert.equal(context.fromKgForTest(60),132.27735731092652);
  assert.equal(context.weightTextForTest(60),'132,28 lb');
  assert.ok(Math.abs(context.volumeInCurrentUnitForTest(100)-220.462262185)<1e-9);
  assert.match(settings,/data-setting="weightUnit"/);
  assert.match(source,/record\.peso_lb\|\|record\.weight_lb/);
});

test('la sincronización finaliza con error si Firebase deja una escritura pendiente', async () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function withTimeout\(promise, timeoutMs, message\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={setTimeout,clearTimeout,Promise,Error};
  vm.runInNewContext(helper[0]+';globalThis.withTimeoutForTest=withTimeout;',context);
  await assert.rejects(
    context.withTimeoutForTest(new Promise(()=>{}),5,'Firebase sin respuesta'),
    /Firebase sin respuesta/
  );
  assert.match(source,/Firebase no respondió al guardar el perfil/);
  assert.match(source,/Firebase no respondió al guardar tus entrenamientos/);
  assert.match(source,/Firebase no respondió al guardar el entreno en curso/);
  assert.match(source,/S\.cloudSyncing=false; render\(\);[\s\S]*?toast\(error && error\.message/);
  assert.match(source,/Promise\.resolve\(\)\.then\(function\(\)\{ return Store\.syncToCloud\(\); \}\)/);
});

test('precarga los valores de la última sesión y respeta el alcance de rutina elegido', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helperNames=['previousExerciseSessions','previousExerciseEntry','applyPreviousValues'];
  const helpers=helperNames.map(name=>{
    const match=source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(match,`missing ${name}`);
    return match[0];
  }).join('\n');
  const context={
    S:{profile:{settings:{previousExerciseScope:'any'}},sessions:[
      {id:'a-old',date:'2026-01-01',ts:1,routineId:'routine-a',entries:[{exId:'press',sets:[{w:60,r:8,rir:2,type:'normal'}]}]},
      {id:'b',date:'2026-01-10',ts:2,routineId:'routine-b',entries:[{exId:'press',sets:[{w:65,r:9,rir:1,type:'normal'}]}]},
      {id:'a-new',date:'2026-01-20',ts:3,routineId:'routine-a',entries:[{exId:'press',sets:[{w:70,r:10,rir:0,type:'normal'}]}]}
    ]},
    setType:row=>row.type||'normal',
    validWeight:value=>Number.isFinite(Number(value))&&Number(value)>=0,
    validReps:value=>Number.isFinite(Number(value))&&Number(value)>0
  };
  vm.runInNewContext(helpers+';globalThis.applyPreviousValuesForTest=applyPreviousValues;',context);
  const anyRows=[{type:'normal',w:'',r:'',rir:''}];
  context.applyPreviousValuesForTest('press',anyRows,false,'routine-b');
  assert.deepEqual(anyRows[0],{type:'normal',w:'70',r:'10',rir:'0'});
  context.S.profile.settings.previousExerciseScope='sameRoutine';
  const routineRows=[{type:'normal',w:'',r:'',rir:''}];
  context.applyPreviousValuesForTest('press',routineRows,false,'routine-b');
  assert.deepEqual(routineRows[0],{type:'normal',w:'65',r:'9',rir:'1'});
  const noRoutineRows=[{type:'normal',w:'',r:'',rir:''}];
  context.applyPreviousValuesForTest('press',noRoutineRows,false,null);
  assert.deepEqual(noRoutineRows[0],{type:'normal',w:'',r:'',rir:''});
});

test('reutiliza pesos anteriores por pareja en ejercicios unilaterales', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const names=['weightCanBeFilled','previousExerciseSessions','previousExerciseEntry','quickFillPreviousWeight'];
  const helpers=names.map(name=>{
    const match=source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(match,`missing ${name}`);
    return match[0];
  }).join('\n');
  const context={
    S:{
      profile:{settings:{previousExerciseScope:'any'}},
      draft:{routineId:null},
      sessions:[{
        id:'previous',date:'2026-10-30',ts:1,
        entries:[{exId:'split-squat',unilateral:true,sets:[
          {w:20,r:10,type:'normal',side:'right',pair:0},
          {w:18,r:10,type:'normal',side:'left',pair:0},
          {w:22,r:9,type:'normal',side:'right',pair:1},
          {w:20,r:9,type:'normal',side:'left',pair:1},
          {w:24,r:8,type:'normal',side:'right',pair:2},
          {w:22,r:8,type:'normal',side:'left',pair:2},
          {w:99,r:10,type:'normal',side:'right'}
        ]}]
      }]
    },
    setType:row=>row.type||'normal',
    validWeight:value=>Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=1000,
    validReps:value=>Number.isFinite(Number(value))&&Number(value)>0&&Number(value)<=500
  };
  vm.runInNewContext(helpers+';globalThis.quickFillPreviousWeightForTest=quickFillPreviousWeight;',context);
  const entry={exId:'split-squat',rows:[
    {type:'normal',right:{w:'',r:'',rir:''},left:{w:'',r:'',rir:''}},
    {type:'normal',right:{w:'25',r:'',rir:'',weightTouched:true},left:{w:'',r:'',rir:''}},
    {type:'normal',right:{w:'',r:'',rir:''},left:{w:'',r:'',rir:''}}
  ]};
  assert.equal(context.quickFillPreviousWeightForTest(entry,{unilateral:true}),true);
  assert.equal(entry.rows[0].right.w,'20');
  assert.equal(entry.rows[0].left.w,'18');
  assert.equal(entry.rows[1].right.w,'25');
  assert.equal(entry.rows[1].left.w,'20');
  assert.equal(entry.rows[2].right.w,'24');
  assert.equal(entry.rows[2].left.w,'22');
  assert.equal(entry.rows[1].right.r,'');
  assert.equal(entry.rows[1].left.r,'');

  context.S.sessions[0].entries[0].sets.forEach(set=>{delete set.pair;});
  const emptyEntry={exId:'split-squat',rows:[{type:'normal',right:{w:'',r:'',rir:''},left:{w:'',r:'',rir:''}}]};
  assert.equal(context.quickFillPreviousWeightForTest(emptyEntry,{unilateral:true}),false);
  assert.equal(emptyEntry.rows[0].right.w,'');
});

test('copia solo pesos no editados y respeta cada lado en ejercicios unilaterales', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const names=['weightCanBeFilled','copyFirstWeightToUntouched'];
  const helpers=names.map(name=>{
    const match=source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(match,`missing ${name}`);
    return match[0];
  }).join('\n');
  const context={
    setType:row=>row.type||'normal',
    validWeight:value=>Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=1000,
    ensureRowMode:row=>row
  };
  vm.runInNewContext(helpers+';globalThis.copyWeightsForTest=copyFirstWeightToUntouched;',context);
  const entry={rows:[
    {type:'normal',w:'60',weightTouched:true,r:'8'},
    {type:'normal',w:'70',weightTouched:false,r:'12',rir:'1'},
    {type:'normal',w:'75',weightTouched:true,r:'9'},
    {type:'normal',w:'',weightTouched:true,r:'10'},
    {type:'normal',w:'',r:'8'},
    {type:'warmup',w:'20',weightTouched:false}
  ]};
  const copied=context.copyWeightsForTest(entry,false);
  assert.equal(copied.sourceAvailable,true);
  assert.equal(copied.copied,2);
  assert.equal(entry.rows[1].w,'60');
  assert.equal(entry.rows[1].r,'12');
  assert.equal(entry.rows[1].rir,'1');
  assert.equal(entry.rows[2].w,'75');
  assert.equal(entry.rows[3].w,'');
  assert.equal(entry.rows[4].w,'60');
  assert.equal(entry.rows[5].w,'20');
  const unilateral={rows:[
    {type:'normal',right:{w:'20',weightTouched:false},left:{w:'18',weightTouched:false}},
    {type:'normal',right:{w:'22',weightTouched:true},left:{w:'',weightTouched:false}},
    {type:'normal',right:{w:'',weightTouched:false},left:{w:'16',weightTouched:false}}
  ]};
  const copiedSides=context.copyWeightsForTest(unilateral,true);
  assert.equal(copiedSides.copied,3);
  assert.equal(unilateral.rows[1].right.w,'22');
  assert.equal(unilateral.rows[1].left.w,'18');
  assert.equal(unilateral.rows[2].right.w,'20');
  assert.equal(unilateral.rows[2].left.w,'18');
  assert.match(source,/target\.weightTouched=true/);
  assert.match(source,/data-act="copy-first-weight"/);
});

test('alternativas, modo simple y borrado reversible están conectados al entrenamiento', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const settings=fs.readFileSync('./settings.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  const readme=fs.readFileSync('./README.md','utf8');
  assert.match(source,/previousExerciseScope:'any'/);
  assert.match(settings,/data-setting="previousExerciseScope"/);
  assert.match(source,/function applyPreviousValues\(/);
  assert.match(source,/data-cfg="substitution"/);
  assert.match(source,/data-workout-substitution/);
  assert.match(source,/function resetEntryExercise\(/);
  assert.match(source,/case 'substitution-confirm':/);
  assert.match(source,/data-act="workout-simple-toggle"/);
  assert.match(source,/workout-card-simple/);
  assert.ok(styles.includes('.workout-card-simple .set:not(.head) .in{min-height:50px'));
  assert.match(source,/case 'rm-set':[\s\S]*?toast\('Serie quitada del entreno', 'Deshacer'/);
  assert.match(source,/case 'rm-ex':[\s\S]*?toast\('Ejercicio quitado del entreno', 'Deshacer'/);
  assert.match(readme,/ejercicios\s+alternativos/i);
  assert.match(readme,/alcance de\s+búsqueda/);
});

test('un sustituto reemplaza solo el ejercicio actual y permite volver al original', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function resetEntryExercise\(entry, exerciseId\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  const exercises={
    original:{id:'original',sets:2,warmupSets:0,unilateral:false,min:6,max:10,inc:2},
    alternate:{id:'alternate',sets:3,warmupSets:0,unilateral:true,min:8,max:12,inc:2}
  };
  const routine={items:[{exId:'original',sets:2,unilateral:false}]};
  const context={
    S:{draft:{routineId:'routine'},profile:{settings:{previousExerciseScope:'any'}}},
    exById:id=>exercises[id],
    clone:value=>JSON.parse(JSON.stringify(value)),
    cancelRestForRow:()=>{},
    effEx:entry=>Object.assign({},exercises[entry.exId],entry.cfg||{}),
    planFor:()=>({nextW:20}),
    newRow:(_weight,unilateral)=>unilateral?{type:'normal',right:{w:'',r:'',rir:''},left:{w:'',r:'',rir:''}}:{type:'normal',w:'',r:'',rir:''},
    warmupSettings:()=>({warmupMode:'manual'}),
    plannedRow:(_plan,unilateral)=>unilateral
      ?{type:'normal',right:{w:'',r:'',rir:''},left:{w:'',r:'',rir:''}}
      :{type:'normal',w:'',r:'',rir:''},
    applyPreviousValues:()=>{},
    syncAutoWarmupWeights:()=>{}
  };
  vm.runInNewContext(helper[0]+';globalThis.resetEntryExerciseForTest=resetEntryExercise;',context);
  const entry={baseExId:'original',exId:'original',cfg:{sets:2,unilateral:false},routineCfg:{sets:2,unilateral:false},rows:[{type:'normal'}]};
  assert.equal(context.resetEntryExerciseForTest(entry,'alternate'),true);
  assert.equal(entry.exId,'alternate');
  assert.equal(entry.substituteFor,'original');
  assert.equal(entry.cfg.unilateral,true);
  assert.equal(routine.items[0].exId,'original');
  assert.equal(context.resetEntryExerciseForTest(entry,'original'),true);
  assert.equal(entry.exId,'original');
  assert.equal(entry.cfg.unilateral,false);
  assert.equal(entry.substituteFor,undefined);
  assert.equal(routine.items[0].exId,'original');
});

test('la comparación muestra el progreso de reps y el cambio de esfuerzo', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helpers=['hasEffortValue','previousEffortText','compareWorkSet','completedComparisonHtml','previousReferenceHtml']
    .map(name=>{
      const match=source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
      assert.ok(match,`missing ${name}`);
      return match[0];
    }).join('\n');
  const context={
    S:{profile:{settings:{mode:'rir'}}},
    fmt:value=>String(value),
    weightText:value=>`${value} kg`,
    esc:value=>String(value),
    dFmt:value=>value,
    previousWorkSet:()=>({set:{w:60,r:8,rir:2},session:{date:'2026-10-30',routineName:'Torso A'}})
  };
  vm.runInNewContext(helpers+';globalThis.compareWorkSetForTest=compareWorkSet;globalThis.previousReferenceHtmlForTest=previousReferenceHtml;',context);
  assert.equal(context.compareWorkSetForTest({w:60,r:9,rir:1},{w:60,r:8,rir:2}),
    'sumaste 1 repetición más con el mismo peso · más esfuerzo (RIR 2 → RIR 1)');
  assert.match(context.compareWorkSetForTest({w:60,r:8,rir:''},{w:60,r:8,rir:2}),/esfuerzo actual sin registrar \(anterior RIR 2\)/);
  const row={w:'60',r:'9',rir:'1',restTriggered:true};
  const summary=vm.runInNewContext('completedComparisonHtml('+JSON.stringify(row)+',{set:{w:60,r:8,rir:2},session:{date:"2026-10-30",routineName:"Torso A"}},false)',context);
  assert.match(summary,/sumaste 1 repetición más/);
  const unilateral=vm.runInNewContext('completedComparisonHtml({restTriggered:true,right:{w:"20",r:"9",rir:"1"},left:{w:"20",r:"8",rir:"2"}},{set:{right:{w:20,r:8,rir:2},left:{w:20,r:8,rir:2}},session:{}},true)',context);
  assert.match(unilateral,/Derecho:/);
  assert.match(unilateral,/Izquierdo:/);
  const reference=context.previousReferenceHtmlForTest('press',0,false);
  assert.match(reference,/2026-10-30 · Torso A/);
  assert.match(reference,/RIR 2/);
  context.S.profile.settings.mode='rpe';
  assert.match(context.previousReferenceHtmlForTest('press',0,false),/RPE 8/);
});

test('el resumen del entreno anterior coincide con el objetivo actual y omite ejercicios nuevos', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helper=source.match(/function previousWorkoutSummaryHtml\([\s\S]*?\n\}/);
  assert.ok(helper,'missing previousWorkoutSummaryHtml');
  const context={
    dFmt:value=>value,
    esc:value=>String(value),
    setsText:sets=>sets.map(set=>`${set.w} × ${set.r}`).join(' | '),
    weightText:value=>`${value} kg`
  };
  vm.runInNewContext(helper[0]+';globalThis.previousSummaryForTest=previousWorkoutSummaryHtml;',context);
  const summary=context.previousSummaryForTest({
    status:'reps',
    last:{date:'2026-10-30',sets:[{w:60,r:8},{w:60,r:9}]},
    displayTarget:'60 kg × 10 · 10 · 10'
  });
  assert.match(summary,/Último entreno · 2026-10-30/);
  assert.match(summary,/60 × 8 \| 60 × 9/);
  assert.match(summary,/Hoy busca:<\/strong> 60 kg × 10 · 10 · 10/);
  assert.equal(context.previousSummaryForTest({status:'nuevo'}),'');
  assert.match(source,/previousWorkoutSummaryHtml\(p\) \+ goalHtml\(ex,p\)/);
});

test('los filtros de sustitución acotan por equipo y grupo, y el cambio unilateral pide confirmación', () => {
  const source=fs.readFileSync('./app.js','utf8');
  const helperNames=['substitutionFilterKey','substitutionFilter','filteredSubstitutions','substitutionNeedsConfirmation'];
  const helpers=helperNames.map(name=>{
    const match=source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(match,`missing ${name}`);
    return match[0];
  }).join('\n');
  const exercises={
    bench:{id:'bench',equipment:'barbell',muscle:'chestMid'},
    dumbbellPress:{id:'dumbbellPress',equipment:'dumbbell',muscle:'chestUpper',unilateral:false},
    pushup:{id:'pushup',equipment:'bodyweight',muscle:'chestMid',unilateral:false},
    row:{id:'row',equipment:'cable',muscle:'lats',unilateral:true}
  };
  const context={
    S:{substitutionFilters:{'workout:entry':{equipment:'dumbbell',muscle:'chest'}},profile:{exercises:{bench:{substitutions:['dumbbellPress','pushup','row']}}}},
    EQUIPMENT_TYPES:{barbell:'Barra',dumbbell:'Mancuernas',bodyweight:'Peso corporal',cable:'Polea'},
    exById:id=>exercises[id],
    exerciseEquipment:exercise=>exercise.equipment,
    muscleId:exercise=>exercise.muscle,
    muscleGroupId:id=>id.indexOf('chest')===0?'chest':'back',
    exerciseSubstitutions:id=>context.S.profile.exercises[id].substitutions,
    entryHasWorkoutData:entry=>entry.hasData,
    effEx:entry=>entry.exercise
  };
  vm.runInNewContext(helpers+';globalThis.filteredSubstitutionsForTest=filteredSubstitutions;globalThis.substitutionNeedsConfirmationForTest=substitutionNeedsConfirmation;',context);
  assert.deepEqual(Array.from(context.filteredSubstitutionsForTest('bench','workout','entry')),['dumbbellPress']);
  assert.equal(context.substitutionNeedsConfirmationForTest({hasData:false,exercise:{unilateral:false}},'row'),true);
  assert.equal(context.substitutionNeedsConfirmationForTest({hasData:false,exercise:{unilateral:false}},'dumbbellPress'),false);
  assert.equal(context.substitutionNeedsConfirmationForTest({hasData:true,exercise:{unilateral:false}},'dumbbellPress'),true);
});

test('protege el borrador al cambiar rutina y crea respaldos después de cambios importantes', () => {
  const app=fs.readFileSync('./app.js','utf8');
  assert.match(app,/typeof S\.confirm==='string' && S\.confirm\.indexOf\('start:'\)===0/);
  assert.match(app,/data-act="start-routine-confirm"/);
  assert.match(app,/case 'start-routine-confirm'/);
  assert.match(app,/case 'start-routine-cancel'/);
  assert.match(app,/createAutoBackup\(\);[\s\S]*?return true/);
  assert.match(app,/Store\.saveSession\(session\)\.then\(function\(\)[\s\S]*?updateRoutineFromDraft\(\)/);
  assert.ok(!/if\(updateRoutine && !updateRoutineFromDraft\(\)\{[\s\S]*?\n\s*S\.finishSaving = true/.test(app));
});

test('la interfaz prioriza el siguiente paso y compacta controles secundarios', () => {
  const app=fs.readFileSync('./app.js','utf8');
  const styles=fs.readFileSync('./styles.css','utf8');
  const library=fs.readFileSync('./library.js','utf8');
  const routineViews=fs.readFileSync('./routine-views.js','utf8');
  assert.match(app,/class="card history-tools"/);
  assert.match(app,/history-tools-chevron/);
  assert.match(app,/if\(!latest\) out \+= routineQuick\(\) \+ suggestHtml\(\)/);
  assert.match(styles,/\.workout-overview\{position:sticky;top:8px;z-index:4;box-shadow/);
  assert.match(styles,/\.history-tools>summary/);
  assert.match(styles,/\.history-tools-fields/);
  assert.match(library,/routine-card-menu/);
  assert.match(library,/routine-primary-action/);
  assert.match(routineViews,/routine-detail-actions/);
  assert.match(routineViews,/routine-editor-actions/);
  assert.match(styles,/\.routine-card-menu-panel/);
  assert.match(styles,/\.routine-editor-actions\{position:sticky/);
  assert.match(routineViews,/details class="card routine-editor-item"/);
  assert.match(routineViews,/item\.exId===openItemExId\?' open':''/);
  assert.match(routineViews,/routine-editor-summary-meta/);
  assert.match(styles,/\.routine-editor-item>summary/);
  assert.match(styles,/\.workout-overview\{gap:var\(--space-1\);padding:var\(--space-1\) var\(--space-1\)/);
  assert.match(styles,/\.workout-overview-stats strong\{font-size:var\(--text-base\)\}/);
  assert.match(styles,/\.workout-card-toggle\{min-height:42px\}/);
  assert.match(styles,/\.set \.in\{height:48px/);
});
