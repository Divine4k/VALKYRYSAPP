/* Phone app: texts that speak of a computer, dragging, folders to choose or the Recycle Bin, said the phone's way. Loaded after i18n/*.js. */
(function () {
  var T = {
    nl: {
      tagline: "Voeg inkooporders toe en maak kant-en-klare facturen.", noCards: "Nog geen inkooporders toegevoegd. Je kunt er meerdere tegelijk kiezen; ze krijgen opeenvolgende factuurnummers.", dropHint: "Voeg PDF’s van inkooporders toe (ook via Delen of „Openen met” vanuit je mail):",
      foldersIntro: "De app bewaart je facturen en inkooporders zelf. De statistieken en de lijst met nieuwe inkooporders worden hieruit gelezen.",
      folderIntro: "Nieuwe facturen worden hier automatisch in opgeslagen. Van elke factuur komt ook een kopie in Downloads/Valkyrys op je telefoon.",
      folderIntroPo: "Hier komen de inkooporders (PDF’s) in die je toevoegt of die uit je mail worden gehaald. Hieruit komen de nieuwe inkooporders en de statistieken.",
      dupShow: "Delen", docsRevealAria: "Factuur {0} delen", saveAsDir: "Losse bestanden in Downloads/Valkyrys", saveAsDirPick: "Opslaan in Downloads/Valkyrys",
      delBin: "De bestanden worden uit de app verwijderd, ook de kopie in Downloads/Valkyrys.", delSomeFail: "Niet alles kon worden verwijderd.", docsLooseDelAsk: "{0} verwijderen?", docsLooseDeleted: "Verwijderd: {0}",
      delToastFiles: "De bestanden van {0} zijn verwijderd.", delToastAll: "{0} is verwijderd, met de bestanden. Het nummer is weer vrij.",
      tAutoHint: "Volgt de instelling van je telefoon (licht of donker)", pinOn: "Pincode staat aan: de app vraagt erom bij het openen.",
      pinHint: "De pincode vergrendelt de app bij het openen, en opnieuw als je de app langer dan 5 minuten niet gebruikt hebt. De bestanden op je telefoon worden er niet door versleuteld.",
      mailSafe: "Je wachtwoord wordt versleuteld op deze telefoon bewaard en nergens anders heen gestuurd dan naar je e-maildienst.",
    },
    en: {
      tagline: "Add purchase orders and make ready-made invoices.", noCards: "No purchase orders added yet. You can pick several at once; they get consecutive invoice numbers.", dropHint: "Add purchase order PDFs (also with Share or “Open with” from your mail):",
      foldersIntro: "The app keeps your invoices and purchase orders itself. The statistics and the list of new purchase orders are read from them.",
      folderIntro: "New invoices are saved here automatically. A copy of every invoice also goes into Downloads/Valkyrys on your phone.",
      folderIntroPo: "The purchase orders (PDFs) you add or that are fetched from your mail are kept here. New purchase orders and the statistics come from it.",
      dupShow: "Share", docsRevealAria: "Share invoice {0}", saveAsDir: "Separate files into Downloads/Valkyrys", saveAsDirPick: "Save into Downloads/Valkyrys",
      delBin: "The files are removed from the app, and so is the copy in Downloads/Valkyrys.", delSomeFail: "Not everything could be deleted.", docsLooseDelAsk: "Delete {0}?", docsLooseDeleted: "Deleted: {0}",
      delToastFiles: "The files of {0} were deleted.", delToastAll: "{0} was deleted, with its files. The number is free again.",
      tAutoHint: "Follows your phone’s setting (light or dark)", pinOn: "A PIN is set: the app asks for it when it opens.",
      pinHint: "The PIN locks the app when it opens, and again when you have not used the app for more than 5 minutes. The files on your phone are not encrypted by it.",
      mailSafe: "Your password is stored encrypted on this phone and sent nowhere but to your email service.",
    },
    pl: {
      tagline: "Dodaj zamówienia zakupu i twórz gotowe faktury.", noCards: "Nie dodano jeszcze zamówień. Możesz wybrać kilka naraz; dostaną kolejne numery faktur.", dropHint: "Dodaj PDF-y zamówień (także przez Udostępnij lub „Otwórz za pomocą” z poczty):",
      foldersIntro: "Aplikacja sama przechowuje Twoje faktury i zamówienia zakupu. Statystyki i lista nowych zamówień są z nich odczytywane.",
      folderIntro: "Nowe faktury są tu zapisywane automatycznie. Kopia każdej faktury trafia też do Pobrane/Valkyrys w telefonie.",
      folderIntroPo: "Tu trafiają zamówienia zakupu (PDF), które dodajesz lub które są pobierane z poczty. Stąd pochodzą nowe zamówienia i statystyki.",
      dupShow: "Udostępnij", docsRevealAria: "Udostępnij fakturę {0}", saveAsDir: "Osobne pliki w Pobrane/Valkyrys", saveAsDirPick: "Zapisz w Pobrane/Valkyrys",
      delBin: "Pliki zostaną usunięte z aplikacji, razem z kopią w Pobrane/Valkyrys.", delSomeFail: "Nie wszystko udało się usunąć.", docsLooseDelAsk: "Usunąć {0}?", docsLooseDeleted: "Usunięto: {0}",
      delToastFiles: "Usunięto pliki faktury {0}.", delToastAll: "Usunięto {0} razem z plikami. Numer jest znów wolny.",
      tAutoHint: "Zgodnie z ustawieniem telefonu (jasny lub ciemny)", pinOn: "Kod PIN jest ustawiony: aplikacja prosi o niego przy otwarciu.",
      pinHint: "Kod PIN blokuje aplikację przy otwarciu oraz ponownie, gdy nie używasz jej dłużej niż 5 minut. Pliki w telefonie nie są przez niego szyfrowane.",
      mailSafe: "Hasło jest przechowywane w postaci zaszyfrowanej w tym telefonie i wysyłane wyłącznie do Twojej usługi poczty.",
    },
  };
  var I = window.VALK_I18N || {};
  for (var l in T) if (I[l]) for (var k in T[l]) I[l][k] = T[l][k];
})();
