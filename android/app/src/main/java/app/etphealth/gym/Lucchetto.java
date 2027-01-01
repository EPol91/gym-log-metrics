package app.etphealth.gym;

import android.app.Activity;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lo sblocco di una pagina privata: impronta, o il codice del telefono.
 *
 * La finestra e' quella di Android: l'impronta e il codice non passano mai
 * dall'app, che riceve solo «si» o «no». Nessun codice da inventare ne' da
 * salvare qui.
 *
 * sblocca() risponde sempre, senza errori da interpretare:
 *   { ok: true }                         riconosciuto
 *   { ok: false, motivo: "annullato" }   finestra chiusa
 *   { ok: false, motivo: "senza-blocco" } il telefono non ha impronta ne' codice
 *   { ok: false, motivo: "errore", testo }
 */
@CapacitorPlugin(name = "Lucchetto")
public class Lucchetto extends Plugin {

  private CancellationSignal inCorso;

  @PluginMethod
  public void sblocca(PluginCall call) {
    // Impronta e codice nella stessa finestra esistono da Android 11.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      no(call, "errore", "Serve Android 11 o piu' recente");
      return;
    }
    final Activity a = getActivity();
    final int chi = BiometricManager.Authenticators.BIOMETRIC_STRONG
        | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    a.runOnUiThread(() -> {
      try {
        BiometricManager m = a.getSystemService(BiometricManager.class);
        if (m == null || m.canAuthenticate(chi) == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
          no(call, "senza-blocco", null);
          return;
        }
        // Una finestra alla volta: quella di prima, se c'e', si chiude.
        if (inCorso != null) inCorso.cancel();
        final CancellationSignal mia = new CancellationSignal();
        inCorso = mia;

        new BiometricPrompt.Builder(a)
            .setTitle(call.getString("titolo", "Pagina privata"))
            .setAllowedAuthenticators(chi)
            .setConfirmationRequired(false)
            .build()
            .authenticate(mia, a.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
              @Override
              public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                if (inCorso == mia) inCorso = null;
                JSObject o = new JSObject();
                o.put("ok", true);
                call.resolve(o);
              }

              // Un dito sbagliato non arriva qui: la finestra resta aperta e
              // riprova da sola. Qui si finisce solo quando si chiude.
              @Override
              public void onAuthenticationError(int codice, CharSequence testo) {
                if (inCorso == mia) inCorso = null;
                boolean chiusa = codice == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                    || codice == BiometricPrompt.BIOMETRIC_ERROR_CANCELED;
                boolean senza = codice == BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL;
                no(call, chiusa ? "annullato" : senza ? "senza-blocco" : "errore",
                    testo == null ? null : testo.toString());
              }
            });
      } catch (RuntimeException e) {
        inCorso = null;
        no(call, "errore", e.getMessage());
      }
    });
  }

  /**
   * L'anteprima nell'elenco delle app recenti: finche' la pagina privata e'
   * aperta non deve mostrarne il contenuto. Gli screenshot restano possibili.
   */
  @PluginMethod
  public void nascondiAnteprima(PluginCall call) {
    final boolean si = Boolean.TRUE.equals(call.getBoolean("si", false));
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      final Activity a = getActivity();
      a.runOnUiThread(() -> a.setRecentsScreenshotEnabled(!si));
    }
    call.resolve();
  }

  private void no(PluginCall call, String motivo, String testo) {
    JSObject o = new JSObject();
    o.put("ok", false);
    o.put("motivo", motivo);
    if (testo != null) o.put("testo", testo);
    call.resolve(o);
  }
}
