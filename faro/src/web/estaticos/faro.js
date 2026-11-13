// El Faro en el navegador: las passkeys (entrar, añadir una y confirmar que eres tú), confirmar antes de lo que no
// se deshace, copiar una llave, tus horas en tu zona y tu sistema destacado en las descargas. Todo lo demás de la web
// funciona sin JavaScript; esto solo añade lo que sin él no se puede.
;(function () {
  'use strict'

  var CEREMONIAS = {
    entrar: { opciones: '/entrar/passkey/opciones', respuesta: '/entrar/passkey', tipo: 'entrar' },
    reautenticar: { opciones: '/reautenticar/passkey/opciones', respuesta: '/reautenticar/passkey', tipo: 'entrar' },
    anadir: { opciones: '/cuenta/passkeys/opciones', respuesta: '/cuenta/passkeys', tipo: 'registrar' },
  }

  // Solo se sigue a rutas de este mismo sitio («/algo», nunca «//otro» ni «/\otro»).
  var rutaPropia = function (ir) { return typeof ir === 'string' && /^\/(?![\/\\])/.test(ir) }

  /** POST JSON con la sesión. Si el Faro dice adónde ir (hecho, o «confirma que eres tú»), se va y devuelve null. */
  function pedir(url, cuerpo) {
    return fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(cuerpo || {}),
    }).then(function (r) {
      return r.json().catch(function () { return null }).then(function (datos) {
        if (datos && rutaPropia(datos.ir)) { location.assign(datos.ir); return null }
        if (!r.ok) {
          var e = new Error((datos && datos.mensaje) || 'Algo ha fallado. Vuelve a intentarlo.')
          e.datos = datos
          throw e
        }
        return datos
      })
    })
  }

  /** Lo que le pasó a la passkey, dicho como lo diría una persona. */
  function explicar(e) {
    var codigo = e && e.code
    var nombre = e && e.name
    if (codigo === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || nombre === 'InvalidStateError') return 'Esa passkey ya está en tu cuenta.'
    if (codigo === 'ERROR_CEREMONY_ABORTED' || nombre === 'AbortError') return null
    if (nombre === 'NotAllowedError') return 'No se usó ninguna passkey (la cancelaste o tardó demasiado).'
    if (nombre === 'SecurityError' || codigo === 'ERROR_INVALID_DOMAIN' || codigo === 'ERROR_INVALID_RP_ID') return 'Este dominio no puede usar passkeys. Usa tu correo.'
    return (e && e.message) || 'Algo ha fallado. Vuelve a intentarlo.'
  }

  function avisar(sitio, texto) {
    if (!sitio) return
    sitio.textContent = texto || ''
    sitio.hidden = !texto
  }

  var W = function () { return window.SimpleWebAuthnBrowser }
  var hayPasskeys = function () { return !!(W() && W().browserSupportsWebAuthn()) }

  /** Una ceremonia entera: opciones → el autenticador → el Faro. Devuelve null si el Faro ya llevó a otra página. */
  function ceremonia(clave, extra) {
    var c = CEREMONIAS[clave]
    return pedir(c.opciones).then(function (o) {
      if (!o) return null
      var paso = c.tipo === 'registrar'
        ? W().startRegistration({ optionsJSON: o.opciones })
        : W().startAuthentication({ optionsJSON: o.opciones, useBrowserAutofill: !!(extra && extra.autorrelleno) })
      return paso.then(function (respuesta) {
        return pedir(c.respuesta, { ceremonia: o.ceremonia, respuesta: respuesta, siguiente: (extra && extra.siguiente) || null })
          .catch(function (e) {
            // Una passkey que el Faro no conoce (se borró de la cuenta): el navegador la deja de ofrecer.
            if (e.datos && e.datos.olvidar && W().sendSignal) {
              W().sendSignal({ signalName: 'unknownCredential', rpID: e.datos.olvidar.rpID, credentialID: respuesta.id }).catch(function () {})
            }
            throw e
          })
      })
    })
  }

  function botonesPasskey() {
    var botones = document.querySelectorAll('[data-passkey]')
    if (!botones.length) return
    if (!hayPasskeys()) {
      for (var i = 0; i < botones.length; i++) {
        var b = botones[i]
        b.disabled = true
        b.title = 'Este navegador no admite passkeys'
        avisar(errorDe(b), 'Este navegador no admite passkeys: usa tu correo.')
      }
      return
    }
    Array.prototype.forEach.call(botones, function (b) {
      b.addEventListener('click', function () {
        var sitio = errorDe(b)
        avisar(sitio, '')
        b.disabled = true
        b.setAttribute('aria-busy', 'true')
        ceremonia(b.dataset.passkey, { siguiente: b.dataset.siguiente })
          .catch(function (e) { avisar(sitio, explicar(e)) })
          .then(function () { b.disabled = false; b.removeAttribute('aria-busy') })
      })
    })
  }

  // El sitio de los errores es el más cercano al botón (cada botón de passkey lleva el suyo debajo).
  function errorDe(b) {
    for (var n = b.parentElement; n; n = n.parentElement) {
      var e = n.querySelector('[data-error]')
      if (e) return e
    }
    return null
  }

  /** Passkeys en el autorrelleno del campo de correo: eliges tu passkey donde escribirías el correo. */
  function autorrelleno() {
    var campo = document.querySelector('[data-autofill-passkey]')
    if (!campo || !hayPasskeys() || !W().browserSupportsWebAuthnAutofill) return
    W().browserSupportsWebAuthnAutofill().then(function (si) {
      if (!si) return
      var boton = document.querySelector('[data-passkey="entrar"]')
      ceremonia('entrar', { autorrelleno: true, siguiente: boton && boton.dataset.siguiente })
        // Nadie lo pidió todavía: si el autorrelleno falla, se calla (el botón sigue ahí).
        .catch(function () {})
    })
  }

  /** Lo que no se deshace se confirma antes (el formulario sigue funcionando sin JS: entonces no pregunta). */
  function confirmaciones() {
    document.addEventListener('submit', function (ev) {
      var f = ev.target
      if (f instanceof HTMLFormElement && f.dataset.confirmar && !window.confirm(f.dataset.confirmar)) ev.preventDefault()
    })
  }

  function copiar() {
    document.addEventListener('click', function (ev) {
      var b = ev.target instanceof Element && ev.target.closest('[data-copiar]')
      if (!b) return
      var origen = document.querySelector(b.dataset.copiar)
      if (!origen || !navigator.clipboard) return
      navigator.clipboard.writeText(origen.textContent.trim()).then(function () {
        var antes = b.textContent
        b.textContent = 'Copiada'
        setTimeout(function () { b.textContent = antes }, 1600)
      })
    })
  }

  /** Las fechas llegan en UTC (el Faro no sabe tu zona); aquí se dicen en la tuya. */
  function horasLocales() {
    var dia = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' })
    var completa = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    Array.prototype.forEach.call(document.querySelectorAll('time[data-local]'), function (t) {
      var d = new Date(t.getAttribute('datetime'))
      if (isNaN(d.getTime())) return
      t.textContent = (t.dataset.local === 'dia' ? dia : completa).format(d)
      t.title = d.toISOString()
    })
  }

  /** En las descargas, tu sistema va primero y destacado (en un Mac no se sabe el procesador: van los dos). */
  function tuSistema() {
    var ua = navigator.userAgent
    var todo = ((navigator.userAgentData && navigator.userAgentData.platform) || '') + ' ' + ua
    var prefijo = /Windows/i.test(todo) ? 'win-' : /Mac/i.test(todo) && !/iPhone|iPad/i.test(ua) ? 'mac-' : /Linux|X11/i.test(todo) && !/Android/i.test(ua) ? 'linux-' : null
    if (!prefijo) return
    var arm = /aarch64|arm64|armv8/i.test(ua)
    var mios = Array.prototype.filter.call(document.querySelectorAll('li[data-sistema]'), function (li) {
      var s = li.dataset.sistema
      return s.indexOf(prefijo) === 0 && (prefijo !== 'linux-' || (s === 'linux-arm64') === arm)
    })
    for (var i = mios.length - 1; i >= 0; i--) {
      mios[i].classList.add('tuyo')
      mios[i].parentElement.insertBefore(mios[i], mios[i].parentElement.firstElementChild)
    }
  }

  botonesPasskey()
  autorrelleno()
  confirmaciones()
  copiar()
  horasLocales()
  tuSistema()
})()
