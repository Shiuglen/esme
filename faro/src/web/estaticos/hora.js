// El cielo del Faro sigue tu hora: se pone antes de pintar (este script no espera) para que no haya un parpadeo de
// mediodía a noche. Sin JS, el cielo se queda de día.
;(function () {
  var h = new Date()
  var t = h.getHours() + h.getMinutes() / 60
  document.documentElement.dataset.hora = t >= 5 && t < 7 ? 'alba' : t >= 7 && t < 17 ? 'dia' : t >= 17 && t < 20.5 ? 'tarde' : 'noche'
})()
