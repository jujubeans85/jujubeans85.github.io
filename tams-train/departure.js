(() => {
  'use strict';
  const select = document.querySelector('#coast-stop');
  if (!select) return;
  const ferry = window.TAM_NOTES?.['manly-wharf'];
  const ferryClue = document.querySelector('#ferry-clue');
  if (ferry) {
    ferryClue.querySelector('[data-boat-fact]').textContent = ferry.fact;
    ferryClue.querySelector('[data-boat-joke]').textContent = ferry.joke;
    ferryClue.querySelector('[data-boat-source]').href = ferry.source;
  } else { ferryClue.hidden = true; }
  const localDate = Object.fromEntries(
    new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).map(part => [part.type, part.value])
  );
  const date = [localDate.year, localDate.month, localDate.day].join('-');
  const tomorrow = date === '2026-12-11';
  const today = date === '2026-12-12';
  const firstWeekend = today || tomorrow;
  document.querySelector('[data-launch-label]').textContent = tomorrow ? 'Plan tomorrow’s ride' : today ? 'Plan today’s ride' : 'Plan a ride from Manly';
  document.querySelector('#ride-day').textContent = firstWeekend ? 'Saturday 12 December · Northbound' : 'Northbound from Manly';
  document.querySelector('#saturday-advice').hidden = !firstWeekend;
  document.querySelector('#time-hint').textContent = firstWeekend
    ? 'Choose Saturday 12 December and your leave time in Trip Planner.'
    : 'Choose your day and leave time in Trip Planner.';
  function updateDestination() {
    const planner = new URL('https://transportnsw.info/trip-planner/plan');
    planner.searchParams.set('from', '209573');
    if (select.value) planner.searchParams.set('to', select.value);
    document.querySelector('#plan-north').href = planner.href;
    document.querySelector('#rail-destination').textContent = select.value
      ? select.options[select.selectedIndex].textContent : 'the Central Coast';
  }
  select.addEventListener('change', updateDestination);
  updateDestination();
})();
