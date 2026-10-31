// El cielo del Faro sigue tu hora: se pone antes de pintar (este script no espera) para que no haya un parpadeo de
// mediodía a noche. Sin JS, el cielo se queda de día. Y el haz del faro barre solo en la primera página de la visita:
// en las siguientes ya está quieto donde lo dejaste.
;(function () {
  var d = document.documentElement
  var h = new Date()
  var t = h.getHours() + h.getMinutes() / 60
  d.dataset.hora = t >= 5 && t < 7 ? 'alba' : t >= 7 && t < 17 ? 'dia' : t >= 17 && t < 20.5 ? 'tarde' : 'noche'
  try {
    if (sessionStorage.getItem('faro-visto')) d.dataset.visto = ''
    else sessionStorage.setItem('faro-visto', '1')
  } catch (e) { /* sin almacenamiento, el haz barre cada vez: nada se rompe */ }
})()
