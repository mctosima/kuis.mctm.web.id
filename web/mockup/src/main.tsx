import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor, type Scenario } from './Editor';
import './mock.css';
import { Quizzes, Start } from './Pages';

type View = Scenario | 'list' | 'start' | 'ready';

const views: { group: string; items: [View, string, string][] }[] = [
  {
    group: 'Editor soal',
    items: [
      ['normal', 'Kuis biasa', 'Coba ubah sesuatu, lalu lihat tanda simpan di kanan atas. Tidak ada yang benar-benar disimpan.'],
      ['empty', 'Kuis baru, masih kosong', 'Mulai dari “Tulis soal pertama”.'],
      ['draft', 'Ada soal yang belum selesai', 'Soal 3 dan 5 belum selesai. Tetap tersimpan, tetapi belum bisa dimainkan.'],
      ['conflict', 'Diubah di jendela lain', 'Coba kedua tombolnya. Yang kamu ketik ada di penjelasan soal 1.'],
      ['offline', 'Koneksi terputus', 'Tunggu sekitar 15 detik: tersimpan sendiri begitu tersambung lagi.'],
      ['login', 'Sesi masuk berakhir', 'Tulisan tetap ada. Tekan “Lanjutkan menyimpan”.'],
      ['blocked', 'Tulisan terlalu panjang', 'Penjelasan soal 3 melewati batas.'],
    ],
  },
  {
    group: 'Halaman lain yang ikut berubah',
    items: [
      ['list', 'Kuis saya', 'Tambahannya: “Edit soal” dan tanda belum lengkap. Ganti nama, Duplikat, dan Hapus tidak aktif di contoh ini.'],
      ['start', 'Sebelum mulai, kuis belum lengkap', 'Menggantikan tombol “Buka ruang tunggu”.'],
      ['ready', 'Sebelum mulai, kuis lengkap', 'Tambahannya: “Edit soal”. “Buka ruang tunggu” tidak aktif di contoh ini.'],
    ],
  },
];
const all = views.flatMap((v) => v.items);
const fromAddress = () => all.find(([key]) => key === new URLSearchParams(location.search).get('keadaan'))?.[0] ?? 'normal';

function Mockup() {
  const [view, setView] = useState<View>(fromAddress);
  const [round, setRound] = useState(0);
  const [preview, setPreview] = useState(false);
  const [name, setName] = useState<string>();
  const go = (next: View, title?: string) => {
    history.replaceState(null, '', `?keadaan=${next}`);
    setName(title);
    setView(next);
    setRound((n) => n + 1);
    window.scrollTo(0, 0);
  };
  const editing = !['list', 'start', 'ready'].includes(view);
  // The pages the class may see grow with the screen. The editor is for one reader, so it keeps the normal size.
  useEffect(() => void document.documentElement.classList.toggle('projector', !editing), [editing]);

  return (
    <>
      <div role="region" aria-label="Contoh rancangan, bukan bagian aplikasi" className="border-b-4 border-flame bg-[#1d1d1f] px-4 py-3 text-[16px] leading-snug text-[#ffffff] md:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-2">
          <label className="flex min-w-0 items-center gap-2 max-sm:w-full">
            <span className="shrink-0">Contoh keadaan</span>
            <select value={view} onChange={(e) => go(e.target.value as View)} className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#8e8e93] bg-[#1d1d1f] px-3 text-[#ffffff]">
              {views.map(({ group, items }) => (
                <optgroup key={group} label={group}>
                  {items.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {editing && (
            <label className="hidden min-h-[44px] items-center gap-2 xl:flex">
              <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} className="size-5" />
              Tempat pratinjau HP
            </label>
          )}
          <p className="w-full text-pretty text-[#d1d1d6]">
            {all.find(([key]) => key === view)![2]}
          </p>
        </div>
      </div>
      {view === 'list' ? (
        <Quizzes onEdit={go} onCreate={(title) => go('empty', title)} onStart={(finished) => go(finished ? 'ready' : 'start')} />
      ) : view === 'start' || view === 'ready' ? (
        <Start finished={view === 'ready'} onEdit={() => go(view === 'start' ? 'draft' : 'normal')} onList={() => go('list')} />
      ) : (
        <Editor key={round} name={name} scenario={view as Scenario} preview={preview} onLeave={() => go('list')} />
      )}
    </>
  );
}

const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => document.documentElement.classList.toggle('dark', dark.matches);
applyTheme();
dark.addEventListener('change', applyTheme);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Mockup />
  </StrictMode>,
);
