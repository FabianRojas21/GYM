'use strict';

const {test,expect}=require('@playwright/test');

test('mantiene el foco al pasar entre reglas numéricas de un ejercicio en móvil',async({page})=>{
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

  const exercise=page.locator('.exercise-detail-page');
  await expect(exercise.locator('[data-plan-field="repsMin"]').first()).toBeVisible();
  await expect(exercise.locator('[data-cfg="inc"]').first()).toBeHidden();
  await exercise.locator('.exercise-advanced-settings > summary').first().tap();
  const increment=exercise.locator('[data-cfg="inc"]');
  const availableLoad=exercise.locator('[data-cfg="loadStep"]');
  await page.evaluate(()=>{window.availableLoadInput=document.querySelector('[data-cfg="loadStep"]');});
  await increment.tap();
  await increment.press('Control+A');
  await increment.pressSequentially('3');
  await availableLoad.tap();
  await expect(availableLoad).toBeFocused();
  expect(await page.evaluate(()=>window.availableLoadInput.isConnected)).toBe(true);

  const minReps=exercise.locator('[data-plan-field="repsMin"][data-slot="0"]');
  const maxReps=exercise.locator('[data-plan-field="repsMax"][data-slot="0"]');
  await page.evaluate(()=>{window.maxRepsInput=document.querySelector('[data-plan-field="repsMax"][data-slot="0"]');});
  await availableLoad.press('Control+A');
  await availableLoad.pressSequentially('2');
  await minReps.tap();
  await expect(minReps).toBeFocused();
  expect(await page.evaluate(()=>window.maxRepsInput.isConnected)).toBe(true);

  await minReps.press('Control+A');
  await minReps.pressSequentially('8');
  await maxReps.tap();
  await expect(maxReps).toBeFocused();
  expect(await page.evaluate(()=>window.maxRepsInput===document.activeElement)).toBe(true);

  const setAdvanced=exercise.locator('.set-plan-advanced').first();
  await setAdvanced.locator('summary').tap();
  await exercise.locator('.set-plan-slot [data-plan-field="type"]').first().selectOption('topset');
  await expect(setAdvanced).toHaveAttribute('open','');
  await expect(exercise.locator('.exercise-advanced-settings').first()).toHaveAttribute('open','');
});

test('mantiene el foco al cambiar reglas numéricas dentro del editor de rutina en móvil',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="rutinas"]').click();
  await page.locator('[data-act="rut-new"]').first().click();
  await page.locator('[data-rf="name"]').fill('Rutina móvil');
  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="rpick"][data-lib="Press banca"]').click();

  const routineItem=page.locator('.routine-editor-item').filter({hasText:'Press banca'});
  await expect(routineItem.locator('[data-it="inc"]')).toBeHidden();
  await routineItem.locator('.exercise-advanced-settings > summary').tap();
  const increment=page.locator('[data-it="inc"][data-i="0"]');
  const availableLoad=page.locator('[data-it="loadStep"][data-i="0"]');
  await page.evaluate(()=>{window.routineLoadInput=document.querySelector('[data-it="loadStep"][data-i="0"]');});
  await increment.tap();
  await increment.press('Control+A');
  await increment.pressSequentially('3');
  await availableLoad.tap();
  await expect(availableLoad).toBeFocused();
  expect(await page.evaluate(()=>window.routineLoadInput.isConnected)).toBe(true);
});

test('mantiene el foco y el valor al reducir el alto desde Yo en móvil',async({page})=>{
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  await page.locator('.tab[data-tab="yo"]').click();
  await page.locator('[data-act="profile-section"][data-section="ejercicios"]').click();
  await page.locator('[data-act="profile-open-exercise"]').filter({hasText:'Press banca'}).click();

  const exercise=page.locator('.exercise-detail-page');
  await exercise.locator('.exercise-advanced-settings > summary').first().tap();
  const increment=exercise.locator('#cfg-inc');
  await increment.tap();
  await increment.press('Control+A');
  await increment.pressSequentially('3');
  await expect(increment).toBeFocused();
  await expect(increment).toHaveValue('3');

  await page.setViewportSize({width:390,height:500});
  await page.waitForTimeout(300);
  await expect(increment).toBeFocused();
  await expect(increment).toHaveValue('3');
});
