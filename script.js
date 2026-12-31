document.querySelectorAll('figure img').forEach(img => {
  const missing = () => img.parentElement.classList.add('missing');
  img.addEventListener('error', missing);
  if (img.complete && img.naturalWidth === 0) missing();

  // Click a map to enlarge it; click again to close
  img.addEventListener('click', () => img.classList.toggle('zoom'));
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape')
    document.querySelectorAll('.zoom').forEach(i => i.classList.remove('zoom'));
});
