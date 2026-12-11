(() => {
  'use strict';
  const form = document.querySelector('#journey-planner');
  const destination = form.elements.destination;
  const origin = form.elements.origin;
  const official = document.querySelector('#nsw-planner');
  function updatePlanner() {
    const url = new URL('https://transportnsw.info/trip-planner/plan');
    url.searchParams.set('to', destination.selectedOptions[0].dataset.stop);
    official.href = url.href;
  }
  // With no origin Maps uses the visitor’s device location, or asks where to start.
  form.addEventListener('formdata', event => {
    const from = origin.value.trim();
    if (from) event.formData.set('origin', from);
    else event.formData.delete('origin');
  });
  destination.addEventListener('change', updatePlanner);
  updatePlanner();
})();
