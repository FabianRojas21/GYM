'use strict';

const {test,expect}=require('@playwright/test');

async function openApp(page){
  await page.route('https://www.gstatic.com/**',route=>route.abort());
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.goto('/');
}

test('rutina se edita en una pantalla propia y vuelve a su detalle',async({page})=>{
  await openApp(page);
  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="rutinas"]').click();
  await page.locator('[data-act="rut-new"]').first().click();
  await page.locator('[data-rf="name"]').fill('Rutina navegación');
  await page.locator('[data-act="rut-add"]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="rpick"][data-lib="Press banca"]').click();
  await page.locator('[data-act="rut-save"]').click();

  await expect(page.getByRole('heading',{name:'Rutina navegación'})).toBeVisible();
  await page.locator('[data-act="rut-edit"][aria-label="Editar rutina"]').click();
  await expect(page.locator('.routine-editor-header')).toBeVisible();
  await expect(page.locator('.routine-editor')).toContainText('Press banca');
  await page.locator('.routine-editor-header [data-act="rut-back"]').click();
  await expect(page.getByRole('heading',{name:'Rutina navegación'})).toBeVisible();
  await expect(page.locator('.library-exercise-row')).toContainText('Press banca');
});

test('ejercicio e historial abren vistas propias con acceso a editar y volver',async({page})=>{
  await openApp(page);
  await page.locator('[data-home-start]').click();
  await page.getByLabel('Añadir ejercicio').fill('Press banca');
  await page.locator('[data-act="pick"][data-lib="Press banca"]').click();
  await page.locator('[data-f="w"][data-ei="0"][data-ri="0"]').fill('40');
  await page.locator('[data-f="r"][data-ei="0"][data-ri="0"]').fill('8');
  await page.getByRole('button',{name:'Terminar serie'}).first().click();
  await page.getByRole('button',{name:'Terminar entreno'}).click();
  await expect(page.getByRole('heading',{name:'Resumen del entreno'})).toBeVisible();

  await page.locator('.tab[data-tab="historial"]').click();
  await page.locator('[data-history-session]').first().locator('.history-session-summary').click();
  await expect(page.locator('.history-session-detail')).toContainText('Press banca');
  await page.locator('.history-session-detail [data-act="session-edit"]').click();
  await expect(page.locator('.history-session-edit-page')).toBeVisible();
  await page.locator('.history-session-edit-page .detail-page-back').click();
  await expect(page.locator('.history-session-detail')).toBeVisible();
  await page.locator('[data-act="history-detail-back"]').click();
  await expect(page.locator('.history-session-card')).toBeVisible();

  await page.locator('.tab[data-tab="rutinas"]').click();
  await page.locator('[data-act="library-section"][data-section="ejercicios"]').click();
  await page.getByRole('button',{name:'Ver y editar Press banca'}).click();
  await expect(page.locator('.exercise-detail-page')).toContainText('Reglas de este ejercicio');
  await page.locator('.exercise-detail-page [data-act="exercise-back"]').click();
  await expect(page.locator('[data-act="exercise-open"]')).toBeVisible();
});
