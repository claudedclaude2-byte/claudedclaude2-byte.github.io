(() => {
  'use strict';

  const group = document.querySelector('.case-answer [role="group"]');
  const reason = document.querySelector('.case-reason');
  const choices = group.querySelectorAll('button');
  const evidence = [
    ['The £900 estimate covers the report. It lists no conference fee.', 'Read the estimate on page 2'],
    ['Correct. The extra hour explains the £150 difference. Approval is still an open question.', 'Read the invoice on page 5'],
    ['The email asks who approved the charge. The file contains no answer.', 'Read the email on page 7']
  ];
  choices.forEach(button => button.addEventListener('click', () => {
    const page = button.dataset.page;
    const [answer, label] = evidence[page];
    choices.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    reason.querySelector('p').textContent = answer;
    const source = reason.querySelector('a');
    source.href = '#case-finding-' + page;
    source.textContent = label;
    source.hidden = false;
  }));
  reason.hidden = false;
  group.hidden = false;

  const films = document.querySelectorAll('.film-shelf video');
  films.forEach(film => film.addEventListener('play', () => {
    films.forEach(other => { if (other !== film) other.pause(); });
  }));
})();
