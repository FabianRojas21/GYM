'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Csv=require('./csv.js');

const lyftaCsv=[
  'Title,Date,Duration,Exercise,Superset id,Weight,Reps,Distance,Time,Set Type',
  'Pierna A,2026-12-08 18:25:15,01:12:20,Prensa,,90.000,9,,,NORMAL_SET',
  'Pierna A,2026-12-08 18:25:15,01:12:20,"Extensión, unilateral",,14.700,10,,,LEFT_SET',
  'Pierna A,2026-12-08 18:25:15,01:12:20,"Extensión, unilateral",,14.700,10,,,RIGHT_SET',
  'Pierna A,2026-12-08 18:25:15,01:12:20,Prensa,,70.300,4,,,WARMUP_SET',
  'Torso,2026-12-08 20:00:00,00:45:00,Press,,44.000,8,,,BACK_OFF_SET',
  'Torso,fecha inválida,00:45:00,Press,,44.000,8,,,NORMAL_SET'
].join('\n');

test('interpreta el CSV de Lyfta, conserva sesiones, tipos y rondas unilaterales',()=>{
  const parsed=Csv.parseLyfta(lyftaCsv,'kg');
  assert.equal(parsed.sessions.length,2);
  assert.equal(parsed.setCount,5);
  assert.equal(parsed.skippedRows,1);
  assert.equal(parsed.sessions[0].title,'Pierna A');
  assert.equal(parsed.sessions[0].date,'2026-12-08');
  assert.equal(parsed.sessions[0].durationMs,4340000);
  assert.deepEqual(parsed.sessions[0].entries[0].sets.map(set=>set.type),['normal','warmup']);
  const unilateral=parsed.sessions[0].entries[1];
  assert.equal(unilateral.unilateral,true);
  assert.deepEqual(unilateral.sets.map(set=>[set.side,set.pair]),[['left',0],['right',0]]);
  assert.equal(parsed.sessions[1].entries[0].sets[0].type,'backoff');
});

test('convierte las cargas de Lyfta de libras a kilogramos',()=>{
  const parsed=Csv.parseLyfta(lyftaCsv,'lb');
  assert.ok(Math.abs(parsed.sessions[0].entries[0].sets[0].w-40.8233)<0.0001);
});

test('exporta el formato de Lyfta con pesos, lado y encabezados compatibles',()=>{
  const csv=Csv.exportLyfta([{
    date:'2026-12-08',
    startedAt:new Date(2026,11,8,18,25,15).getTime(),
    durationMs:4340000,
    routineName:'Pierna A',
    entries:[{exId:'press',sets:[{w:90,r:9,type:'normal'},{w:14.7,r:10,type:'normal',side:'left'},{w:14.7,r:10,type:'normal',side:'right'}]}]
  }],()=> 'Prensa','kg');
  const rows=Csv.parse(csv);
  assert.match(csv,/^﻿Title,Date,Duration,Exercise,Superset id,Weight,Reps,Distance,Time,Set Type\r\n/);
  assert.equal(rows.length,3);
  assert.equal(rows[0].title,'Pierna A');
  assert.equal(rows[0].date,'2026-12-08 18:25:15');
  assert.equal(rows[0].duration,'01:12:20');
  assert.deepEqual(rows.map(row=>row['set type']),['NORMAL_SET','LEFT_SET','RIGHT_SET']);
});

test('rechaza CSV que no tenga las columnas esperadas de Lyfta',()=>{
  assert.throws(()=>Csv.parseLyfta('fecha,ejercicio,reps\n2026-12-08,Press,8','kg'),/columnas esperadas de Lyfta/);
});

test('limita el número de filas de datos y pasa ese límite al parser de Lyfta',()=>{
  assert.throws(()=>Csv.parse('a\n1\n2',1),/límite de filas/);
  assert.throws(()=>Csv.parseLyfta(lyftaCsv,'kg',1),/límite de filas/);
  assert.equal(Csv.parse('a\n1',1).length,1);
});

test('neutraliza fórmulas CSV sin alterar valores numéricos negativos',()=>{
  const cells=['=1+1','+SUM(A1:A2)','-2+3','@SUM(A1:A2)','\t=1+1','-12.5'];
  const sanitized=cells.map(Csv.csvCell);
  assert.deepEqual(sanitized.slice(0,5),["'=1+1","'+SUM(A1:A2)","'-2+3","'@SUM(A1:A2)","'\t=1+1"]);
  assert.equal(sanitized[5],'-12.5');
  const csv=Csv.exportLyfta([{
    date:'2026-12-08',
    startedAt:new Date(2026,11,8,18,25,15).getTime(),
    durationMs:60000,
    routineName:'Entreno',
    entries:[{exId:'formula',sets:[{w:20,r:8,type:'normal'}]}]
  }],()=> '=HYPERLINK("https://example.test","clic")','kg');
  assert.match(csv,/"'=HYPERLINK\(""https:\/\/example\.test"",""clic""\)"/);
});
