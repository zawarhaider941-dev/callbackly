'use strict';
/* Landing: pricing toggle + ROI calculator (same math as lib/logic.js roiCalc). */
const REACH_RATE = 0.6;
const $ = (id) => document.getElementById(id);
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

function calc() {
  const mc = Number($('mc').value), jv = Number($('jv').value), cr = Number($('cr').value) / 100;
  $('mcVal').textContent = mc; $('jvVal').textContent = jv; $('crVal').textContent = $('cr').value + '%';
  const missed = mc * 4.33;
  const jobs = missed * REACH_RATE * cr;
  const revenue = jobs * jv;
  $('rMissed').textContent = Math.round(missed);
  $('rJobs').textContent = jobs.toFixed(1);
  $('rRevenue').textContent = money(revenue);
  $('rNet').textContent = money(revenue - 19) + '  (' + (revenue / 19).toFixed(1) + 'x the plan)';
}
['mc', 'jv', 'cr'].forEach((id) => $(id).addEventListener('input', calc));
calc();

const toggle = $('billingToggle');
function setBilling(yearly) {
  toggle.classList.toggle('on', yearly);
  toggle.setAttribute('aria-checked', String(yearly));
  document.querySelectorAll('[data-monthly]').forEach((el) => {
    const m = Number(el.dataset.monthly);
    el.textContent = yearly ? Math.round((m * 10) / 12) : m; // yearly = 2 months free
  });
}
let yearly = false;
toggle.addEventListener('click', () => { yearly = !yearly; setBilling(yearly); });
toggle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); yearly = !yearly; setBilling(yearly); } });
