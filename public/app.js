const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  }
}, { threshold: 0.14 });

document.querySelectorAll('.manifesto-copy, .capabilities article, .method-panel, .company-grid').forEach((element) => {
  element.classList.add('reveal');
  observer.observe(element);
});
