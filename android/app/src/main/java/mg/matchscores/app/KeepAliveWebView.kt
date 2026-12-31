package mg.matchscores.app

import android.content.Context
import android.view.View
import android.webkit.WebView

/**
 * WebView qui peut rester « visible » pour Chromium quand l'écran de l'appli ne l'est plus
 * (écran éteint, appli en arrière-plan). Sinon la page passe en « hidden » : ses minuteurs sont bridés
 * (jusqu'à un réveil par minute) et bet261 peut suspendre ses mises à jour.
 * Actif seulement pendant la collecte en arrière-plan ; le reste du temps, comportement normal.
 */
class KeepAliveWebView(context: Context) : WebView(context) {

    private var realVisibility = View.VISIBLE

    var keepAlive = false
        set(value) {
            if (field == value) return
            field = value
            // Rétablit l'état réel quand on coupe (ou force « visible » si l'appli est déjà cachée)
            super.onWindowVisibilityChanged(if (value) View.VISIBLE else realVisibility)
        }

    override fun onWindowVisibilityChanged(visibility: Int) {
        realVisibility = visibility
        super.onWindowVisibilityChanged(if (keepAlive) View.VISIBLE else visibility)
    }
}
