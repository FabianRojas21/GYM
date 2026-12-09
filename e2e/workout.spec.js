'use strict';

const {test,expect}=require('@playwright/test');

test('registra y termina un entrenamiento desde el flujo móvil',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');

  const start=page.locator('[data-home-start]');
  await expect(start).toBeVisible();
  await expect(start).toContainText('Empezar primer entreno');
  await expect(page.locator('.home-focus-copy strong')).toHaveText('Registra tu siguiente entreno');
  const startPosition=await start.evaluate(element=>element.getBoundingClientRect().top);
  const statsPosition=await page.locator('.weekly-stats').evaluate(element=>element.getBoundingClientRect().top);
  expect(startPosition).toBeLessThan(statsPosition);
  await start.click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();

  const weight=page.locator('[data-f="w"][data-ei="0"][data-ri="0"]');
  const reps=page.locator('[data-f="r"][data-ei="0"][data-ri="0"]');
  await expect(weight).toBeVisible();
  await expect(page.locator('[data-act="screen-awake-toggle"]')).toBeVisible();
  await weight.fill('40');
  await reps.fill('8');
  await page.getByRole('button',{name:'Terminar serie'}).first().click();
  await expect(page.locator('.set[data-ri="1"]')).toHaveAttribute('data-current-set','true');
  await expect(page.locator('.set[data-ri="0"]')).toHaveClass(/is-complete/);
  await expect(page.locator('.set-finish-done')).toBeVisible();
  await expect(page.getByRole('button',{name:'Terminar entreno'})).toBeEnabled();
  await page.getByRole('button',{name:'Terminar entreno'}).click();

  await expect(page.getByRole('heading',{name:'Resumen del entreno'})).toBeVisible();
  await expect(page.locator('.workout-summary .suggest .nm').first()).toHaveText('Press banca');
  await expect(page.locator('.workout-summary')).toContainText('1 serie efectiva');
  await page.locator('.tab[data-tab="hoy"]').click();
  const muscleRow=page.locator('.weekly-muscle-list:not(:has(>p)) .weekly-muscle-row').first();
  await expect(muscleRow).toBeVisible();
  const muscleRowLayout=await muscleRow.evaluate(element=>{
    const total=element.querySelector('strong');
    const row=element.getBoundingClientRect(),value=total.getBoundingClientRect();
    return {rowRight:row.right,valueRight:value.right,valueWidth:total.clientWidth,valueScrollWidth:total.scrollWidth};
  });
  expect(muscleRowLayout.valueRight).toBeLessThanOrEqual(muscleRowLayout.rowRight+1);
  expect(muscleRowLayout.valueScrollWidth).toBeLessThanOrEqual(muscleRowLayout.valueWidth);
  await page.locator('.tab[data-tab="historial"]').click();
  const savedWorkout=page.locator('[data-history-session]').first();
  await expect(page.locator('.history-month-heading')).toBeVisible();
  await savedWorkout.locator('.history-session-summary').click();
  await expect(page.locator('.history-session-detail')).toContainText('Press banca');
  await expect(page.locator('.history-detail-stats')).toContainText('Volumen');
  await expect(page.locator('.history-detail-stats')).toContainText('efectivas');
  await page.locator('.history-session-detail [data-act="session-edit"]').click();
  await expect(page.locator('.history-session-edit-page')).toBeVisible();
  await expect(page.locator('[data-session-meta="date"]')).toBeVisible();
  await page.locator('.history-session-edit-page .detail-page-back').click();
  await expect(page.locator('.history-session-detail')).toBeVisible();
  await page.locator('.history-session-detail [data-act="session-make-routine"]').click();
  await expect(page.locator('.routine-editor-header')).toBeVisible();
  await page.locator('.routine-editor-header [data-act="rut-back"]').click();
  await page.locator('[data-act="library-section"][data-section="ejercicios"]').click();
  await page.getByRole('button',{name:'Ver y editar Press banca'}).click();
  await expect(page.locator('.exercise-detail-page')).toContainText('Reglas de este ejercicio');
  await page.locator('.exercise-detail-page [data-act="exercise-back"]').click();
  await expect(page.locator('[data-act="exercise-open"]')).toBeVisible();
  const viewport=await page.evaluate(()=>({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth}));
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.width);
});

test('recupera el borrador de entrenamiento después de recargar',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();

  const weight=page.locator('[data-f="w"][data-ei="0"][data-ri="0"]');
  const reps=page.locator('[data-f="r"][data-ei="0"][data-ri="0"]');
  await weight.fill('42,5');
  await reps.fill('9');
  await expect(page.locator('#draft-save-status')).toContainText('Guardado en este dispositivo');
  await page.reload();

  await expect(page.locator('[data-f="w"][data-ei="0"][data-ri="0"]')).toHaveValue('42,5');
  await expect(page.locator('[data-f="r"][data-ei="0"][data-ri="0"]')).toHaveValue('9');
});

test('permite editar rápidamente peso, reps y esfuerzo en móvil',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();

  const firstSet=page.locator('.set[data-ri="0"]');
  const weight=firstSet.locator('[data-f="w"]');
  const reps=firstSet.locator('[data-f="r"]');
  await weight.fill('40');
  await reps.fill('8');
  await firstSet.locator('[data-act="adjust-set"][data-field="r"][data-direction="1"]').click();
  await expect(reps).toHaveValue('9');
  await firstSet.locator('[data-act="adjust-set"][data-field="w"][data-direction="1"]').click();
  await expect(weight).not.toHaveValue('40');
  await firstSet.locator('[data-act="set-effort"][data-value="2"]').click();
  await expect(firstSet.locator('.effort-chip.is-selected')).toHaveText('2');

  await firstSet.locator('[data-act="finish-set"]').click();
  await expect(firstSet).toHaveClass(/is-complete/);
  await expect(firstSet.locator('.set-compact-summary')).toContainText('✓');
  await expect(firstSet.locator('[data-f="w"]')).toBeHidden();
  await firstSet.locator('[data-act="undo-finish-set"]').click();
  await expect(firstSet).not.toHaveClass(/is-complete/);
  await expect(firstSet.locator('[data-f="w"]')).toBeVisible();
});

test('mantiene el temporizador de descanso compacto y accesible en móvil',async({page})=>{
  await page.setViewportSize({width:360,height:640});
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();

  const firstSet=page.locator('.set[data-ri="0"]');
  await firstSet.locator('[data-f="w"]').fill('40');
  await firstSet.locator('[data-f="r"]').fill('8');
  await firstSet.locator('[data-act="finish-set"]').click();

  const timer=page.locator('#rest-timer');
  await expect(timer).toBeVisible();
  await expect(timer.locator('#rest-clock')).toContainText(':');
  await expect(timer.locator('[data-act="rest-add"]')).toBeVisible();
  await expect(timer.locator('[data-act="rest-stop"]')).toBeVisible();
  await timer.locator('[data-act="rest-add"]').click();
  await page.locator('.set[data-ri="1"]').scrollIntoViewIfNeeded();
  const compactLayout=await page.evaluate(()=>{
    const timer=document.querySelector('#rest-timer');
    const timerRect=timer.getBoundingClientRect();
    const controls=timer.querySelector('.row');
    const controlRects=Array.from(controls.querySelectorAll('.btn'),button=>button.getBoundingClientRect());
    const finish=document.querySelector('.workout-finish');
    const finishButton=finish.querySelector('[data-act="finish"]').getBoundingClientRect();
    const nav=document.querySelector('nav.tabs').getBoundingClientRect();
    const set=document.querySelector('.set[data-ri="1"]').getBoundingClientRect();
    const finishRect=finish.getBoundingClientRect();
    const visibleSetHeight=Math.min(set.bottom,finishRect.top,nav.top,innerHeight)-Math.max(set.top,timerRect.bottom,0);
    return {
      availableHeight:Math.min(finishRect.top,nav.top)-timerRect.bottom,
      visibleSetHeight,
      timerHeight:timerRect.height,
      buttonRows:new Set(controlRects.map(rect=>Math.round(rect.top))).size,
      finishVisible:finishButton.bottom>0&&finishButton.top<nav.top
    };
  });
  expect(compactLayout.availableHeight).toBeGreaterThanOrEqual(250);
  expect(compactLayout.visibleSetHeight).toBeGreaterThan(0);
  expect(compactLayout.timerHeight).toBeLessThan(90);
  expect(compactLayout.buttonRows).toBe(1);
  expect(compactLayout.finishVisible).toBe(true);
  await timer.locator('[data-act="rest-stop"]').click();
  await expect(timer.locator('#rest-clock')).toHaveText('Listo');

  const viewport=await page.evaluate(()=>({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth}));
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.width);
});

test('resalta la siguiente serie y pliega el ejercicio al completarlo',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();

  for(let ri=0;ri<3;ri++){
    await page.locator(`[data-f="w"][data-ei="0"][data-ri="${ri}"]`).fill('40');
    await page.locator(`[data-f="r"][data-ei="0"][data-ri="${ri}"]`).fill('8');
  }
  for(let ri=0;ri<3;ri++){
    await page.locator(`.set[data-ri="${ri}"] [data-act="finish-set"]`).click();
    if(ri<2) await expect(page.locator(`.set[data-ri="${ri+1}"]`)).toHaveAttribute('data-current-set','true');
  }
  const exerciseCard=page.locator('.workout-card[data-ei="0"]');
  await expect(exerciseCard).toHaveClass(/is-collapsed/);
  await expect(exerciseCard.locator('.workout-progress')).toHaveText('3/3 series');
  await expect(exerciseCard.locator('.workout-card-summary')).toHaveText('Completado · listo para el resumen');
  await page.locator('[data-act="focus-next-set"]').click();
  await expect(page.locator('[data-act="finish"]')).toBeFocused();
});

test('inicia con ejercicios compactos y avanza al siguiente bloque',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  await page.locator('[data-act="start"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Sentadilla');
  await page.locator('[data-act="pick"][data-lib="Sentadilla"]').click();

  await expect(page.locator('.workout-card[data-ei="0"]')).toHaveClass(/is-collapsed/);
  await expect(page.locator('.workout-card[data-ei="1"]')).toHaveClass(/is-collapsed/);
  const secondCard=page.locator('.workout-card[data-ei="1"]');
  const mobileSpacing=await page.evaluate(()=>{
    const first=document.querySelector('.workout-card[data-ei="0"]');
    const second=document.querySelector('.workout-card[data-ei="1"]');
    return {
      headPadding:getComputedStyle(first.querySelector('.workout-card-head')).paddingBottom,
      collapsedGap:getComputedStyle(second).marginTop
    };
  });
  expect(mobileSpacing).toEqual({headPadding:'0px',collapsedGap:'-4px'});
  await page.locator('.workout-card[data-ei="0"] .workout-card-toggle').click();
  await expect(page.locator('.workout-card[data-ei="0"]')).not.toHaveClass(/is-collapsed/);
  await expect.poll(()=>secondCard.evaluate(element=>getComputedStyle(element).marginTop)).toBe('2px');

  const firstSet=page.locator('.workout-card[data-ei="0"] .set[data-ri="0"]');
  await firstSet.locator('[data-f="w"]').fill('40');
  await firstSet.locator('[data-f="r"]').fill('8');
  await firstSet.locator('[data-act="finish-set"]').click();
  for(let ri=1;ri<3;ri++){
    const set=page.locator(`.workout-card[data-ei="0"] .set[data-ri="${ri}"]`);
    await set.locator('[data-f="w"]').fill('40');
    await set.locator('[data-f="r"]').fill('8');
    await set.locator('[data-act="finish-set"]').click();
  }
  await expect(page.locator('.workout-card[data-ei="0"]')).toHaveClass(/is-collapsed/);
  await expect(page.locator('.workout-card[data-ei="1"]')).not.toHaveClass(/is-collapsed/);
  await expect.poll(()=>secondCard.evaluate(element=>getComputedStyle(element).marginTop)).toBe('6px');
});

test('mantiene la pantalla activa o comunica la limitación del navegador',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  test.skip(!(await page.evaluate(()=>Boolean(navigator.wakeLock))),'Wake Lock no está disponible en este navegador');

  const toggle=page.locator('[data-act="screen-awake-toggle"]');
  await toggle.click();
  await expect.poll(async()=>await toggle.getAttribute('aria-pressed')==='true'||await page.locator('#toast').isVisible()).toBe(true);
  if(await toggle.getAttribute('aria-pressed')==='true'){
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed','false');
  }else{
    await expect(page.locator('#toast')).not.toBeEmpty();
  }
});

test('muestra la recomendación de progresión del ejercicio guardado',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  await page.locator('[data-f="w"][data-ei="0"][data-ri="0"]').fill('40');
  await page.locator('[data-f="r"][data-ei="0"][data-ri="0"]').fill('8');
  await page.getByRole('button',{name:'Terminar serie'}).first().click();
  await page.getByRole('button',{name:'Terminar entreno'}).click();
  await expect(page.getByRole('heading',{name:'Resumen del entreno'})).toBeVisible();
  await page.locator('.tab[data-tab="hoy"]').click();
  await expect(page.locator('.home-focus-copy small')).toContainText('no hay una semana anterior comparable');
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.setViewportSize({width:1280,height:900});
  await page.locator('[data-act="library-section"][data-section="ejercicios"]').click();
  await page.locator('[data-act="exercise-open"]').filter({hasText:'Press banca'}).click();
  const exercise=page.locator('.exercise-detail-page');
  await expect(exercise).toContainText('Próximo:');
  await expect(exercise).toContainText('Próximo: 40 kg × 9');
  await exercise.locator('.exercise-advanced-settings').first().locator(':scope > summary').click();
  await expect(exercise.locator('.weight-setting-help')).toHaveCount(4);
  const firstHelp=exercise.locator('.weight-setting-help').first();
  await firstHelp.locator('summary').click();
  await expect(firstHelp).toHaveAttribute('open','');
  await expect(firstHelp).toContainText('Cuánto quieres aumentar al cumplir el objetivo');
  const planLayout=await exercise.locator('.set-plan-editor').evaluate(element=>{
    const plan=element.getBoundingClientRect(),fields=element.parentElement.getBoundingClientRect();
    return {planWidth:plan.width,fieldsWidth:fields.width};
  });
  expect(Math.abs(planLayout.planWidth-planLayout.fieldsWidth)).toBeLessThan(2);
});

test('crea y abre una rutina desde la biblioteca',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="rutinas"]').click();
  await page.locator('[data-act="rut-new"]').first().click();

  await expect(page.getByRole('heading',{name:'Nueva rutina'})).toBeVisible();
  await page.locator('[data-rf="name"]').fill('Rutina E2E');
  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="rpick"][data-lib="Press banca"]').click();
  await page.locator('[data-act="rut-save"]').click();

  await expect(page.getByRole('heading',{name:'Rutina E2E'})).toBeVisible();
  await expect(page.locator('.library-exercise-row')).toContainText('Press banca');
  await page.locator('[data-act="rut-edit"][aria-label="Editar rutina"]').click();
  await expect(page.getByRole('heading',{name:'Editar rutina'})).toBeVisible();
  await page.locator('[data-act="rut-cancel"]').click();
  await expect(page.getByRole('heading',{name:'Rutina E2E'})).toBeVisible();
  await page.locator('[data-act="routine-back"]').click();
  const search=page.locator('[data-library-search]');
  await expect(search).toBeVisible();
  await search.fill('Rutina E2E');
  await expect(page.locator('.library-card').filter({hasText:'Rutina E2E'})).toBeVisible();
  await expect(page.locator('.library-card').filter({hasText:'Rutina E2E'}).locator('.routine-card-volume')).toContainText('3 series efectivas');
});

test('mantiene abierto el ejercicio de rutina que se está ajustando',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="rutinas"]').click();
  await page.locator('[data-act="rut-new"]').first().click();
  await page.locator('[data-rf="name"]').fill('Rutina con varios ejercicios');

  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="rpick"][data-lib="Press banca"]').click();
  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Sentadilla');
  await page.locator('[data-act="rpick"][data-lib="Sentadilla"]').click();
  await page.locator('[data-act="rut-save"]').click();

  await expect(page.getByRole('heading',{name:'Rutina con varios ejercicios'})).toBeVisible();
  await page.locator('[data-act="rut-edit"][aria-label="Editar rutina"]').click();
  const first=page.locator('.routine-editor-item').filter({hasText:'Press banca'});
  const second=page.locator('.routine-editor-item').filter({hasText:'Sentadilla'});
  await expect(first).toHaveAttribute('open','');
  await expect(second).not.toHaveAttribute('open','');

  await second.locator('summary.routine-editor-summary').click();
  await expect(second).toHaveAttribute('open','');
  await expect(first).not.toHaveAttribute('open','');
  await second.locator('[data-plan-field="repsMin"][data-i="1"][data-slot="0"]').fill('7');
  await expect(second).toHaveAttribute('open','');
  await expect(first).not.toHaveAttribute('open','');
});

test('aplica un rango a todas las series de trabajo conservando sus otros ajustes',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="rutinas"]').click();
  await page.locator('[data-act="rut-new"]').first().click();
  await page.locator('[data-rf="name"]').fill('Rango compartido');
  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="rpick"][data-lib="Press banca"]').click();

  const plan=page.locator('.set-plan-editor');
  await plan.locator('[data-plan-add]').selectOption('warmup');
  await page.locator('[data-plan-add][data-i="0"]').selectOption('backoff');
  await plan.locator('[data-plan-field="repsMin"][data-slot="3"]').fill('5');
  await plan.locator('[data-plan-field="repsMax"][data-slot="3"]').fill('8');
  await plan.locator('.set-plan-slot').nth(0).locator('.set-plan-advanced > summary').click();
  await plan.locator('[data-plan-field="targetRir"][data-slot="0"]').fill('3');
  await page.evaluate(()=>document.activeElement&&document.activeElement.blur());
  await plan.locator('[data-plan-bulk-min]').fill('10');
  await plan.locator('[data-plan-bulk-max]').fill('15');
  await expect(plan.locator('[data-plan-bulk-min]')).toHaveValue('10');
  await expect(plan.locator('[data-plan-bulk-max]')).toHaveValue('15');
  await page.locator('[data-act="plan-apply-reps"][data-i="0"]').click();
  await expect(page.locator('#toast')).toContainText('Rango aplicado a 4 series de trabajo');

  const types=page.locator('.set-plan-editor [data-plan-field="type"]');
  await expect(types).toHaveCount(5);
  for(const [index,type] of ['normal','normal','normal','warmup','backoff'].entries()){
    await expect(types.nth(index)).toHaveValue(type);
  }
  for(const slot of [0,1,2,4]){
    await expect(page.locator(`[data-plan-field="repsMin"][data-i="0"][data-slot="${slot}"]`)).toHaveValue('10');
    await expect(page.locator(`[data-plan-field="repsMax"][data-i="0"][data-slot="${slot}"]`)).toHaveValue('15');
  }
  await expect(page.locator('[data-plan-field="repsMin"][data-i="0"][data-slot="3"]')).toHaveValue('5');
  await expect(page.locator('[data-plan-field="repsMax"][data-i="0"][data-slot="3"]')).toHaveValue('8');
  await expect(page.locator('[data-plan-field="targetRir"][data-i="0"][data-slot="0"]')).toHaveValue('3');
  await expect(page.locator('[data-plan-field="loadPercent"][data-i="0"][data-slot="0"]')).toHaveValue('100');
  await expect(page.locator('[data-plan-field="progression"][data-i="0"][data-slot="0"]')).toBeChecked();
});

test('guarda un top set y back-off ordenables en una rutina y los carga al entrenar',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="rutinas"]').click();
  await page.locator('[data-act="rut-new"]').first().click();
  await page.locator('[data-rf="name"]').fill('Rutina con back-off');
  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="rpick"][data-lib="Press banca"]').click();

  await page.locator('[data-plan-field="type"][data-i="0"][data-slot="0"]').selectOption('topset');
  await page.locator('[data-plan-add][data-i="0"]').selectOption('backoff');
  await page.locator('[data-plan-field="repsMin"][data-i="0"][data-slot="3"]').fill('8');
  await page.locator('[data-plan-field="repsMax"][data-i="0"][data-slot="3"]').fill('12');
  await page.locator('.set-plan-slot').nth(3).locator('.set-plan-advanced > summary').click();
  await page.locator('[data-plan-field="loadPercent"][data-i="0"][data-slot="3"]').fill('90');
  await page.locator('[data-act="plan-remove"][data-i="0"][data-slot="2"]').click();
  await page.locator('[data-act="plan-remove"][data-i="0"][data-slot="1"]').click();
  await expect(page.locator('[data-plan-field="progression"][data-i="0"][data-slot="0"]')).toBeChecked();
  await expect(page.locator('[data-plan-field="progression"][data-i="0"][data-slot="1"]')).not.toBeChecked();
  await page.locator('[data-act="rut-save"]').click();
  await expect(page.getByRole('heading',{name:'Rutina con back-off'})).toBeVisible();
  await expect(page.locator('.library-exercise-row')).toContainText('Top set');
  await expect(page.locator('.library-exercise-row')).toContainText('Back-off');
  await page.locator('[data-act="rut-edit"][aria-label="Editar rutina"]').click();
  await expect(page.locator('[data-plan-field="loadPercent"][data-i="0"][data-slot="1"]')).toHaveValue('90');
  await page.locator('[data-act="rut-cancel"]').click();
  await page.locator('[data-act="rut-start"]').click();

  await page.locator('.workout-card[data-ei="0"] .workout-card-toggle').click();
  const setTypes=page.locator('.workout-card[data-ei="0"] .set-type');
  await expect(setTypes).toHaveCount(2);
  await expect(setTypes.nth(0)).toHaveValue('topset');
  await expect(setTypes.nth(1)).toHaveValue('backoff');
});

test('guarda una plantilla drop set por ejercicio con tramos y reducción',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="ejercicios"]').click();
  await page.locator('[data-act="exercise-open"]').filter({hasText:'Press banca'}).click();

  await page.locator('[data-plan-add][data-id]').selectOption('dropset');
  await expect(page.locator('[data-plan-field="stages"][data-id]')).toHaveValue('3');
  await expect(page.locator('[data-plan-field="reductionPercent"][data-id]')).toHaveValue('20');
  await page.locator('.tab[data-tab="hoy"]').click();
  await page.locator('.workout-card[data-ei="0"] .workout-card-menu>summary').click();
  await page.locator('.workout-card[data-ei="0"] [data-act="rm-ex"]').click();
  await page.locator('[data-act="start"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"]').filter({hasText:'Press banca'}).first().click();

  const setTypes=page.locator('.workout-card[data-ei="0"] .set-type');
  await expect(setTypes).toHaveCount(6);
  await expect(setTypes.nth(3)).toHaveValue('dropset');
  await expect(setTypes.nth(4)).toHaveValue('dropset');
  await expect(setTypes.nth(5)).toHaveValue('dropset');
  await page.locator('[data-f="w"][data-ei="0"][data-ri="0"]').fill('40');
  await page.locator('[data-f="r"][data-ei="0"][data-ri="0"]').fill('8');
  await page.locator('[data-f="w"][data-ei="0"][data-ri="3"]').fill('20');
  await expect(page.locator('.set-validation-warning')).toContainText('La serie 4 está incompleta');
  await expect(page.getByRole('button',{name:'Terminar entreno'})).toBeEnabled();
});

test('navega por las categorías de Ajustes y vuelve al menú',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="ajustes"]').click();

  await expect(page.getByRole('heading',{name:'Ajustes'})).toBeVisible();
  await page.locator('[data-act="settings-section"][data-section="training"]').click();
  await expect(page.getByRole('heading',{name:'Entrenamiento'})).toBeVisible();
  await expect(page.locator('[data-setting="weightUnit"]')).toBeVisible();
  await page.locator('[data-act="settings-home"]').click();

  await expect(page.getByRole('heading',{name:'Ajustes'})).toBeVisible();
  await page.locator('[data-act="settings-section"][data-section="rest"]').click();
  await expect(page.getByRole('heading',{name:'Descanso y recordatorios'})).toBeVisible();
  await expect(page.locator('[data-setting="reminderEnabled"]')).toBeVisible();
  await page.locator('[data-act="settings-home"]').click();
  await expect(page.locator('.settings-category-card')).toHaveCount(6);
});

test('importa Lyfta con vista previa y mantiene sesiones y rondas por lado',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="data"]').click();
  await page.locator('[data-csv-import-format]').selectOption('lyfta');
  const csv=[
    'Title,Date,Duration,Exercise,Superset id,Weight,Reps,Distance,Time,Set Type',
    'Lyfta Pierna,2026-12-08 18:25:15,01:12:20,Prensa,,90.000,9,,,NORMAL_SET',
    'Lyfta Pierna,2026-12-08 18:25:15,01:12:20,"Extensión, unilateral",,14.700,10,,,LEFT_SET',
    'Lyfta Pierna,2026-12-08 18:25:15,01:12:20,"Extensión, unilateral",,14.700,10,,,RIGHT_SET',
    'Lyfta Pierna,2026-12-08 18:25:15,01:12:20,Prensa,,70.300,4,,,WARMUP_SET',
    'Lyfta Torso,2026-12-08 20:00:00,00:45:00,Press,,44.000,8,,,BACK_OFF_SET',
    'Lyfta Torso,fecha inválida,00:45:00,Press,,44.000,8,,,NORMAL_SET'
  ].join('\n');
  await page.locator('#csv-file').setInputFiles({
    name:'lyfta.csv',
    mimeType:'text/csv',
    buffer:Buffer.from(csv)
  });
  await expect(page.locator('.csv-import-preview')).toContainText('2 entrenos nuevos, 5 series y 3 ejercicios nuevos');
  await expect(page.locator('.csv-import-preview')).toContainText('1 filas inválidas');
  await page.locator('[data-act="csv-import-confirm"]').click();
  await expect.poll(()=>page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    return data.sessions.length;
  })).toBe(2);
  await page.locator('.tab[data-tab="historial"]').click();
  await expect(page.locator('.history-session-card')).toHaveCount(2);
  await expect(page.locator('.history-session-card').first()).toContainText('Lyfta Torso');
  await page.locator('.history-session-card').first().locator('.history-session-summary').click();
  await expect(page.locator('.history-session-detail')).toContainText('Back-off');
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="data"]').click();
  await page.locator('[data-csv-export-format]').selectOption('lyfta');
  await expect(page.locator('[data-csv-export-unit]')).toBeVisible();
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar CSV'}).click();
  const download=await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^sobrecarga-para-lyfta-/);

  await page.locator('#csv-file').setInputFiles({
    name:'lyfta.csv',
    mimeType:'text/csv',
    buffer:Buffer.from(csv)
  });
  await expect(page.locator('.csv-import-preview')).toContainText('0 entrenos nuevos');
  await expect(page.locator('.csv-import-preview')).toContainText('2 ya estaban importadas');
  await expect(page.locator('[data-act="csv-import-confirm"]')).toBeDisabled();
});

test('infiere series habituales, excluye aproximaciones y desempata con la sesión más reciente',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="data"]').click();
  await page.locator('[data-csv-import-format]').selectOption('lyfta');
  const rows=[
    'Title,Date,Duration,Exercise,Superset id,Weight,Reps,Distance,Time,Set Type',
    'Lyfta A,2026-12-01 10:00:00,00:30:00,Bent Over Row,,40,10,,,WARMUP_SET',
    'Lyfta A,2026-12-01 10:00:00,00:30:00,Bent Over Row,,50,8,,,WARMUP_SET',
    'Lyfta A,2026-12-01 10:00:00,00:30:00,Bent Over Row,,60,8,,,WARMUP_SET',
    'Lyfta A,2026-12-01 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta A,2026-12-01 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta B,2026-12-02 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta B,2026-12-02 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta B,2026-12-02 10:00:00,00:30:00,Bent Over Row,,60,10,,,BACK_OFF_SET',
    'Lyfta C,2026-12-03 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta C,2026-12-03 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta C,2026-12-03 10:00:00,00:30:00,Bent Over Row,,50,12,,,DROP_SET',
    'Lyfta D,2026-12-04 10:00:00,00:30:00,Bent Over Row,,40,10,,,WARMUP_SET',
    'Lyfta D,2026-12-04 10:00:00,00:30:00,Bent Over Row,,50,8,,,WARMUP_SET',
    'Lyfta D,2026-12-04 10:00:00,00:30:00,Bent Over Row,,60,8,,,WARMUP_SET',
    'Lyfta D,2026-12-04 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET',
    'Lyfta D,2026-12-04 10:00:00,00:30:00,Bent Over Row,,70,8,,,NORMAL_SET'
  ];
  await page.locator('#csv-file').setInputFiles({
    name:'lyfta-series.csv',mimeType:'text/csv',buffer:Buffer.from(rows.join('\n'))
  });
  await expect(page.locator('.csv-import-preview')).toContainText('Series sugeridas: cantidad más frecuente por sesión');
  await page.locator('[data-act="csv-import-confirm"]').click();
  const imported=await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    const exercise=Object.values(data.profile.exercises).find(item=>item.name==='Bent Over Row');
    return {sets:exercise.sets,sessions:data.sessions.length,rir:data.sessions[0].entries[0].sets[0].rir};
  });
  expect(imported).toEqual({sets:2,sessions:4,rir:null});
});

test('configura ejercicios Lyfta y guarda correcciones de perfil aunque el CSV sea duplicado',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="data"]').click();
  await page.locator('[data-csv-import-format]').selectOption('lyfta');
  const csv=[
    'Title,Date,Duration,Exercise,Superset id,Weight,Reps,Distance,Time,Set Type',
    'Lyfta Torso,2026-12-08 18:25:15,01:00:00,Bench Press (Barbell),,60,8,,,NORMAL_SET',
    'Lyfta Torso,2026-12-08 18:25:15,01:00:00,Pullover,,20,10,,,NORMAL_SET',
    'Lyfta Torso,2026-12-08 18:25:15,01:00:00,Lateral Raise (Dumbbell),,8,12,,,NORMAL_SET',
    'Lyfta Torso,2026-12-08 18:25:15,01:00:00,Dead Hang Stretch,,0,30,,,NORMAL_SET',
    'Lyfta Torso,2026-12-08 18:25:15,01:00:00,Bent Over Row,,40,10,,,NORMAL_SET'
  ].join('\n');
  const file={name:'lyfta.csv',mimeType:'text/csv',buffer:Buffer.from(csv)};
  await page.locator('#csv-file').setInputFiles(file);
  await expect(page.locator('.csv-import-preview')).toContainText('1 entrenos nuevos, 5 series y 5 ejercicios nuevos');
  await expect(page.locator('.csv-import-preview')).toContainText('Dead Hang Stretch');
  await expect(page.locator('.csv-import-preview')).toContainText('Equipo no identificado: Pullover');
  await page.locator('[data-act="csv-import-confirm"]').click();
  await expect.poll(()=>page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    return data.sessions.length;
  })).toBe(1);
  const imported=await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    return Object.values(data.profile.exercises).map(exercise=>({
      name:exercise.name,muscle:exercise.muscle,min:exercise.min,max:exercise.max,equipment:exercise.equipment
    }));
  });
  expect(imported).toEqual(expect.arrayContaining([
    expect.objectContaining({name:'Bench Press',muscle:'chestMid',min:6,max:10}),
    expect.objectContaining({name:'Pullover',muscle:'lats',min:8,max:12}),
    expect.objectContaining({name:'Lateral Raise',muscle:'shoulderLateral',min:8,max:12}),
    expect.objectContaining({name:'Dead Hang Stretch',muscle:'unassigned',equipment:'bodyweight'}),
    expect.objectContaining({name:'Bent Over Row',muscle:'upperBack',equipment:'barbell'})
  ]));
  const effort=await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    return data.sessions[0].entries[0].sets[0].rir;
  });
  expect(effort).toBeNull();

  await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    data.sessions.forEach(session=>delete session.csvImport);
    const bench=Object.values(data.profile.exercises).find(exercise=>exercise.name==='Bench Press');
    bench.muscle='unassigned';
    bench.min=1;
    bench.max=20;
    bench.sets=3;
    bench.equipment='other';
    bench.secondaryMuscles=[];
    localStorage.setItem('sobrecarga:data:v1',JSON.stringify(data));
  });
  await page.reload();
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="data"]').click();
  await page.locator('[data-csv-import-format]').selectOption('lyfta');
  await page.locator('#csv-file').setInputFiles({
    name:'lyfta-repair.csv',
    mimeType:'text/csv',
    buffer:Buffer.from(csv)
  });
  await expect(page.locator('.csv-import-preview')).toContainText('0 entrenos nuevos');
  await expect(page.locator('.csv-import-preview')).toContainText('1 ya estaban importadas');
  await expect(page.getByRole('button',{name:'Guardar correcciones del perfil'})).toBeEnabled();
  await page.locator('[data-act="csv-import-confirm"]').click();
  await expect.poll(()=>page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    return data.sessions.length;
  })).toBe(1);
  const repaired=await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('sobrecarga:data:v1'));
    return Object.values(data.profile.exercises).find(exercise=>exercise.name==='Bench Press');
  });
  expect(repaired).toMatchObject({
    muscle:'chestMid',min:6,max:10,sets:1,equipment:'barbell',
    secondaryMuscles:['tricepsLateral','tricepsMedial','shoulderAnterior']
  });
});

test('rechaza CSV mayores de 5 MB antes de leerlos',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="data"]').click();
  await expect(page.locator('[data-csv-import-progress]')).toBeHidden();
  await page.evaluate(()=>{
    const input=document.querySelector('#csv-file');
    const originalRead=FileReader.prototype.readAsText;
    FileReader.prototype.readAsText=function(){window.csvReadAttempted=true;return originalRead.apply(this,arguments);};
    const transfer=new DataTransfer();
    transfer.items.add(new File([new Uint8Array(5*1024*1024+1)],'large.csv',{type:'text/csv'}));
    input.files=transfer.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect(page.locator('[data-csv-import-progress]')).toContainText('El archivo supera el límite de 5 MB');
  expect(await page.evaluate(()=>window.csvReadAttempted)).toBeUndefined();
});

test('persiste el tema elegido en Ajustes',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="training"]').click();
  const theme=page.locator('[data-setting="theme"]');
  await expect(theme).toHaveValue('auto');
  await theme.selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.reload();
  await page.locator('.tab[data-tab="ajustes"]').click();
  await page.locator('[data-act="settings-section"][data-section="training"]').click();
  await expect(page.locator('[data-setting="theme"]')).toHaveValue('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
});

test('conserva el borrador local al quedar offline',async({page,context})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  await page.locator('[data-f="w"][data-ei="0"][data-ri="0"]').fill('42,5');
  await page.locator('[data-f="r"][data-ei="0"][data-ri="0"]').fill('9');
  await context.setOffline(true);
  await page.locator('[data-f="w"][data-ei="0"][data-ri="0"]').fill('45');
  await expect(page.locator('[data-f="w"][data-ei="0"][data-ri="0"]')).toHaveValue('45');
  const draft=await page.evaluate(()=>JSON.parse(localStorage.getItem('sobrecarga:draft:v1')));
  expect(Number(draft.entries[0].rows[0].w)).toBe(45);
  await context.setOffline(false);
});
