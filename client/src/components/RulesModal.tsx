import { X } from 'lucide-react';

export function RulesModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-[#0c1d16] border border-emerald-500/30 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-black/25">
          <h2 className="font-display text-lg font-extrabold text-amber-300">101 Okey Kuralları & Cezalar</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto slim-scroll space-y-4 text-xs sm:text-sm text-stone-200 leading-relaxed">
          <section>
            <h3 className="font-display font-bold text-emerald-300 mb-1">1. Taşlar, Gösterge ve Okey</h3>
            <p>
              Toplam <b>106 taş</b> (4 renkte 1–13'ten ikişer takım + 2 sahte okey). Başlayan oyuncuya <b>22 taş</b>,
              diğer 3 oyuncuya <b>21 taş</b> dağıtılır. Ortadaki <b>gösterge</b> taşının aynı renkteki bir üst sayısı o elin
              <b> Okey'i (joker)</b> olur (13 ise 1 olur). <b>Sahte okey</b> joker değildir; sadece gerçek okeyin sayısını ve rengini temsil eder.
            </p>
          </section>

          <section>
            <h3 className="font-display font-bold text-emerald-300 mb-1">2. Perler ve El Açma</h3>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>Seri Per:</b> Aynı renkte ardışık en az 3 taş (ör: 7-8-9). <b>12-13-1 kesinlikle geçersizdir!</b></li>
              <li><b>Grup Per:</b> Farklı renklerde aynı sayıdan 3 veya 4 taş (ör: Siyah 10, Kırmızı 10, Mavi 10).</li>
              <li><b>Normal Açış:</b> Perlerin toplamı en az <b>101 puan</b> olmalıdır.</li>
              <li><b>Çift Açış:</b> Aynı renk ve sayıda en az <b>5 çift</b> açılabilir. Çift açan oyuncu normal per açamaz ama yerdeki perlere <b>işleme</b> yapabilir.</li>
              <li><b>4 Oyuncu Çift Açarsa:</b> O el geçersiz sayılır ve sıfır puanla yeniden dağıtılır.</li>
            </ul>
          </section>

          <section>
            <h3 className="font-display font-bold text-emerald-300 mb-1">3. Katlamalı ve Yandan Taş Alma</h3>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>Katlamalı Modda:</b> Sizden önce biri 101'in üstünde açtıysa (ör: 115), en az 1 puan fazla (116) açmalısınız. Çiftte de aynı kural geçerlidir. <b>Eşli modda</b> sadece rakip takımın açılışı barajı yükseltir.</li>
              <li><b>Yandan Taş Alma:</b> Solunuzdakinin attığı taşı sadece <b>hemen elinizi açacaksanız</b> ve o taşı açılışınızda kullanacaksanız alabilirsiniz.</li>
              <li><b>Elden Bitme:</b> Hiç el açmadan ve masadaki perlere işlemeden tek seferde bitirirseniz, katlamalı baraja takılmadan <b>elden</b> bitebilirsiniz.</li>
            </ul>
          </section>

          <section>
            <h3 className="font-display font-bold text-emerald-300 mb-1">4. İşleme ve Okey Takası</h3>
            <p>
              Elini açmış oyuncular, sırası geldiğinde masadaki açık seri veya grup perlere uygun taş <b>işleyebilir</b> (tıklayarak).
              Ayrıca yerde okey bulunan bir perdeki okeyin yerine gerçek taşını koyup <b>Okey'i alabilir</b>!
            </p>
          </section>

          <section>
            <h3 className="font-display font-bold text-rose-300 mb-1">5. Cezalar ve Puanlama</h3>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>Bitiren Oyuncu:</b> Normal <b>-101</b> (Elden x2, Okeyle x2, Çiftle x2 çarpanları uygulanır).</li>
              <li><b>Elini Açmayanlar:</b> <b>+202</b> ceza (bitiş çarpanıyla katlanır).</li>
              <li><b>Elini Açanlar:</b> Elde kalan taşların toplamı kadar ceza (Okey elde kalırsa <b>101</b> sayılır). Çift açtıysa cezası <b>2 katı</b> yazılır.</li>
              <li><b>İşlek Taş Atma:</b> Masada işlenebilir bir taşı yere atmak <b>+101 ceza</b>.</li>
              <li><b>Yere Okey Atma:</b> Bitmeden okeyi yere atmak <b>+101 ceza</b>.</li>
              <li><b>Yandan Alınan Taşla Açış:</b> Sağdaki oyuncu attığınız taşla açarsa size <b>taş × 10</b> (çift açarsa <b>taş × 20</b>) ceza yazılır.</li>
            </ul>
          </section>

          <section>
            <h3 className="font-display font-bold text-sky-300 mb-1">6. Kontroller</h3>
            <p>
              Istakadaki taşları sürükleyerek düzenleyin. İki per arasında mutlaka <b>1 boşluk</b> bırakın ki sistem otomatik tanısın.
              Sesli sohbette mikrofonu açıp kapatmak için <b>M</b> tuşunu kullanabilirsiniz.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
