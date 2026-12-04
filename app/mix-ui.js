import { cleanMix, styles } from './mix.js';
import { listMixPresets, saveMixPreset } from './storage.js';

export function setupMixer({ project, run, save, refresh, status, monitoring, preview }) {
  const $ = id => document.getElementById(id);
  const fields = [...$('mixer').querySelectorAll('[data-mix]')];
  let before = false;
  let analysers, presets = [];
  const samples = new Float32Array(512);
  const meterIds = ['voice','base','master'];
  const settings = () => cleanMix(project()?.mix);

  function describe(field) {
    if (field.dataset.mix === 'balance') {
      const value = Number(field.value);
      $('mix-balance-label').value = value ? (value > 0 ? 'Più voce' : 'Più base') : 'Bilanciato';
      return;
    }
    field.nextElementSibling.value = field.value;
  }
  function sync() {
    const mix = settings();
    const live = monitoring();
    $('mix-style').value = mix.style;
    $('mix-mode').textContent = live ? 'Microfono in prova' : mix.enabled ? before ? 'Ascolto prima' : 'Mix automatico' : 'Manuale';
    $('mix-auto').textContent = mix.enabled ? 'Torna al mix manuale' : 'Mixa automaticamente';
    $('mix-before').setAttribute('aria-pressed',String(before));
    $('mix-before').disabled = !live && (!mix.enabled || !project()?.tracks.length);
    $('mix-save').disabled = !mix.enabled && !live;
    $('mix-monitor-toggle').textContent = live ? 'Ferma ascolto' : 'Avvia ascolto';
    for (const field of fields) {
      field.value = mix[field.dataset.mix];
      field.disabled = live ? ['balance','duck','master'].includes(field.dataset.mix) : !mix.enabled;
      describe(field);
    }
  }
  function apply(mix, message) {
    return run(async () => {
      project().mix = cleanMix(mix);
      before = false;
      sync();
      refresh();
      preview(settings(),before);
      await save();
      status(message);
    });
  }
  async function loadPresets() {
    presets = await listMixPresets();
    const select = $('mix-preset');
    select.replaceChildren(new Option('Carica configurazione…',''),...presets.map(preset => new Option(preset.name,preset.id)));
    select.onchange = () => {
      const preset = presets.find(item => item.id === select.value);
      if (preset) void apply(preset.mix,'Configurazione caricata.');
      select.value = '';
    };
  }
  $('mix-style').onchange = () => {
    const style = $('mix-style').value;
    const mix = settings();
    void apply({...mix,...styles[style],style,enabled:mix.enabled || monitoring()},'Stile selezionato.');
  };
  $('mix-auto').onclick = () => {
    const mix = settings();
    void apply({...mix,enabled:!mix.enabled},mix.enabled ? 'Mix manuale attivo.' : 'Mix automatico attivo.');
  };
  $('mix-before').onclick = () => {
    before = !before;
    sync();
    if (monitoring()) {
      preview(settings(),before);
      status(before ? 'Ascolto del microfono senza effetti.' : 'Ascolto del microfono con effetti.');
    } else {
      refresh();
      status(before ? 'Ascolto del mix manuale. L’esportazione usa il mix automatico.' : 'Ascolto del mix automatico.');
    }
  };
  for (const field of fields) {
    field.oninput = () => {
      describe(field);
      if (monitoring()) preview(cleanMix({...settings(),[field.dataset.mix]:Number(field.value)}),before);
    };
    field.onchange = () => {
      void apply({...settings(),enabled:true,[field.dataset.mix]:Number(field.value)},'Configurazione del progetto aggiornata.');
    };
  }
  $('mix-save').onclick = () => {
    $('mix-save-form').hidden = false;
    $('mix-name').focus();
  };
  $('mix-cancel').onclick = () => { $('mix-save-form').hidden = true; $('mix-save').focus(); };
  $('mix-save-form').onsubmit = event => {
    event.preventDefault();
    const name = $('mix-name').value.trim();
    if (!name) { $('mix-name').focus(); return; }
    const id = name.normalize('NFKC').toLocaleLowerCase('it');
    if (presets.some(preset => preset.id === id) && !confirm('Sostituire la configurazione «'+name+'»?')) return;
    void run(async () => {
      await saveMixPreset({id,name,mix:cleanMix({...settings(),enabled:true})});
      await loadPresets();
      $('mix-save-form').hidden = true;
      $('mix-name').value = '';
      status('Configurazione salvata. Puoi riusarla negli altri progetti.');
    });
  };
  return {
    loadPresets,
    before:() => before,
    resetComparison() { before = false; },
    sync(locked) {
      $('mixer').inert = locked;
      sync();
    },
    reset() {
      before = false;
      $('mix-save-form').hidden = true;
      $('mix-name').value = '';
      sync();
    },
    setMeters(nodes) { analysers = nodes; },
    tick(playing) {
      for (const name of meterIds) {
        const node = playing ? analysers?.get(name) : null;
        let peak = 0;
        if (node) {
          node.getFloatTimeDomainData(samples);
          for (const sample of samples) peak = Math.max(peak,Math.abs(sample));
        }
        $('mix-level-' + name).value = Math.max(0,Math.min(1,1 + Math.log10(peak) / 3));
      }
    },
  };
}
