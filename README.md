# PLCP Discord Console

React + Vite tabanli Discord operasyon paneli.

- Sifreli OAuth Members Stock yonetimi
- Kategori bazli uye teslimati, kontrol ve replacement
- Dcord uzerinden Boosts siparisi ve yerel token stok takibi
- Merkezi, dengeli ve saglik kontrollu Onliner proxy havuzu
- Discord Gateway Onliner ve Rich Presence yonetimi
- Public siparis monitoru

## Gelistirme

```bash
npm install
npm run dev
```

Humanizer REST transportu icin Python 3.10+ ve `primp==2.0.1` gerekir. Varsayilan
Python komutu Windows'ta `python`, diger platformlarda `python3` olur; gerekirse
`PRIMP_PYTHON` ile tam executable yolu verilebilir. Production image bu ortami
`/opt/primp-venv` altinda otomatik kurar. Humanizer, Discord web build numarasini
dinamik olarak cozer ve REST isteklerinde `/experiments` fingerprint'i ile Apex
installation kimligini kullanir; Onliner Gateway IDENTIFY akisi bundan bagimsizdir.

## Build

```bash
npm run build
```

Production container `Dockerfile` ve `nginx.conf` ile SPA fallback destekli olarak calisir.

## UI referansi

Admin footer'indaki **UI Kit** baglantisi (`/ui-kit`), mevcut buton, sekme, form,
rozet, kart, liste, sayfalama ve uyari stillerini canli ornekler ve kopyalanabilir
kodlarla toplar. Ornekler gercek ortak bilesenleri kullanir; demo islemleri
uretim API'lerine istek gondermez. Yeni UI calismalarinda
[UI referansini](docs/ui-reference.md) ve ilgili kaynak bileseni esas alin.

## Siparis oncesi yas kisiti

Siparis oncesi **Age restriction** kontrolu, Boost ve Members siparislerinde
Discord sunucusunun `nsfw_level` bilgisini yeniden okur. `1` veya `3` icin 18+
uyarisi, okunamayan bilgi icin **Age restriction could not be checked** gosterilir.
Uyari acikken siparis olusmaz ve stok ayrilmaz. **Go back** iptal eder;
**Continue anyway** sadece kayitli siparis taslagini onaylar. Join Application
uyarisi da varsa iki onay da korunur. Bu kontrol hesap yasini dogrulamaz.
API istemcileri bilinen kisitli sunucular icin `allowAgeRestricted: true`
gondererek uyarinin goruldugunu belirtir; alan eksikse sunucu HTTP 409 ve
`age_restricted` koduyla durur. Bilinmeyen yas bilgisi mevcut API istemcilerini
tek basina engellemez. Kontrol: `node --test server/discord-age-restriction.test.mjs tools/order-age-restriction.test.mjs`.

## Admin profili

Admin girisi `/console` adresindedir. Eski `/manage` ve `/admin` adresleri ile
tanimlanmamis yollar ana sayfaya doner; panelin oturum kontrolu korunur.

Sag ustteki **Profile**, hesap ve oturum bilgilerini ve sifre degistirme formunu
acar. Ayrica sagdaki cikis ikonu mevcut oturumu kapatir. Yeni sifre 12–128
karakterdir; degisiklik mevcut sifreyi dogrular ve diger oturumlari kapatir.
Ilk kurulumda `ADMIN_USERNAME` / `ADMIN_PASSWORD` (eski `VITE_ADMIN_*` adlari da
desteklenir) `admin_credentials` tablosunu olusturur. Sifre salt + scrypt hash
olarak tutulur. Sonraki baslatmalarda veritabanindaki kayit esas alinir;
ortam degiskenleri profilden degistirilen sifreyi geri almaz.
Kontrol: `node --test server/admin-auth.test.mjs`.

## Members Stock toplu Onliner baglantisi

Members Stock'ta secili hesaplar **Connect selected** ile kayitli tokenlari
kullanilarak Onliner'a eklenebilir. Rich Presence bir defa secilir; profil eklemeleri
sirayla yapilir. Zaten Onliner'da bulunanlar atlanir, basarisiz hesaplar hata
mesajlariyla secili kalir. Kontrol: `node --test tools/community-onliner-connect.test.mjs`.

## Mevcut Members siparislerini baska kategoriye tasima

Stock > Members Stock > kategori yonetimindeki **Move existing orders** (iki yonlu ok)
aksiyonunu kullanin. Kaynak kategoride `OAuth Premium`, hedefte `OAuth Online` secilip
**Preview transfer** ile sayilar gorulur; **Move … orders** aktarimi uygular.
Bu islem yalnizca siparislerin kategori baglantisini degistirir. Teslimat gecmisi,
monitor baglantilari, mevcut destek bitis tarihleri ve Auto Leave kayitlari korunur.
Uye stogu ayrica tasinmis olmalidir. Devam eden teslimat, kontrol ve Auto Leave
islemleri de kesilmeden tasinabilir; sonraki ilerleme kayitlari kategoriyi geri
ceviremez. Ilerleme, mevcut destek tarihleri ve tek kullanimlik leave kayitlari
korunur. Her iki kategoriyi zaten iceren karma siparisler de tasinir. Ayni havuzu
kullansalar da satin alinan bolumlerin uye sayilari, teslimat sayaclari ve destek
bitisleri ayri tutulur; Check members ve Auto Leave ilgili bolumun suresini kullanir.
Kontroller: `node --test server/community-order-category-transfer.test.mjs`.

Veritabani korumasi canli DB'ye baglanmadan, ayri bir bellek ici PostgreSQL ile
test edilebilir. Test paketi uygulamanin bagimliliklarini degistirmez:

```bash
npm install --prefix output/category-transfer-test --no-save --package-lock=false --ignore-scripts --no-audit --no-fund @electric-sql/pglite
node --test server/community-order-category-guard.test.mjs
```

## Ayni sunucuda sirali Members teslimati

Discord sunucu ID'si ayni olan Members siparisleri (Online/Offline, farkli botlar ve
join yontemleri dahil) paralel uye gondermez. Aktif siparis calisirken digerleri
Waiting/Queued olur; Orders ve Monitor bekleme nedenini gosterir. Baska musterinin
siparis numarasi veya monitor baglantisi paylasilmaz. Mevcut ilerleme, stok ayirmasi
ve destek tarihleri korunur. Duraklatilan aktif siparis siradaki yerini tutar;
tamamlanma, Partial, Error veya iptal sonrasi isci temizligi bitince sira acilir.
Web servisinin mevcut 10 saniyelik kurtarma taramasi, Monitor kapali olsa da sirayi
ilerletir. PostgreSQL sunucu kilidi ve sureli isci kayitlari farkli web replikalarini
da kapsar; siparisler yeniden baslatma sonrasinda kayitli yerinden devam eder.
Backend yeniden baslatildiginda `community_server_delivery_leases` tablosu ve kuyruk
indeksi otomatik kurulur. Kontrol: `node --test server/community-server-queue.test.mjs`.

## Kategoriye gore monitor Leave all izni

Kategori ayarlarindaki **Monitor Leave all > Enabled** secenegi musteriye bu
butonu acar. Yeni ve mevcut kategorilerde varsayilan kapalidir; ayar mevcut
siparislere de uygulanir. Karma siparislerde tum kategoriler izin vermelidir.
API her tiklamada guncel izinleri kontrol eder; kapali kategorilerdeki uyeler bu
aksiyonla cikarilamaz. Siparis basina tek kullanim kurali korunur. Admin islemleri
ve otomatik suresi dolan uyeleri cikarma bu ayardan bagimsizdir.

## Musteri monitorunde reaction

Kategori yonetiminde reaction iznini ve destek suresini acin. Siparis olustururken
**Customer reactions** secenegini isaretleyip **50 / 100 / 200 / 500** gunluk limit
secin. Ilk gun hak siparisin uye sayisidir: 500 uyede 500, 100 uyede 100 reaction.
Sonraki gunler secilen gunluk limitle devam eder. Ilk gun, etkinlestirmeden sonraki
ilk Turkiye gece yarisina kadardir.

Orders listesinin satir aksiyonlarindaki **Enable reactions / Manage reactions**
veya siparis detayindaki ayni kontrol ile sonradan acilabilir; gunluk limit
artirilabilir veya dusurulebilir. Hazir degerler veya ozel pozitif bir tam sayi kullanilabilir.
Sonradan ilk kez acilinca ilk gun yine uye sayisi kadar hak verilir. Acik bir
sipariste **Save limit**, ilk gun dahil bugunku hakki ve sonraki gunluk limiti
hemen degistirir; onceki kullanimi silmez veya gunu yeniden baslatmaz. Kullanimin
altina dusurulurse kalan hak 0 olur. Orders'in Reactions sutunu
bugunku limiti, tum gunlerin toplam kullanimini ve bugun kalani gosterir.

**Manage reactions → Disable reactions** musteri erisimini kapatir. Gecmis,
gunluk limit ve ilk acilis tarihi korunur. Tekrar acmak yeni bir ilk gun hakki
vermez; kapali siparisler Orders'ta **Disabled** olarak gorunur.

Reaction ayarlari kayit surumuyle korunur: eski teslimat snapshot'lari yeni
gunluk limiti veya acik/kapali durumunu geri alamaz. Backend baslangicinda
`pulcip_order_reaction_settings_guard` veritabani korumasi kurulur. Bu duzeltme
icin backend de guncellenip yeniden baslatilmalidir. Save limit yaniti,
veritabanina gercekten yazilan degerden uretilir.

Siparis detayindaki **Delivery template**, reaction aciksa bugunku limiti ve
gunluk limiti her zaman ayri satirlarda, bugunku kullanimi/kalani ve monitor
uzerinden nasil kullanilacagini da kopyalar. Kapali veya kullanilamayan
reaction icin yalnizca durum yazilir; hic acilmamis siparislere bu bolum eklenmez.

Monitor, mevcut admin ReactionPanel bilesenini ve ayni gonderim motorunu
kullanir. Orders detayinda da ayni panel vardir; iki ekran ayni gunluk hakki ve
gecmisi gosterir. Basliktaki geri sayim saniyelik guncellenir; sifirlaninca haklar
yeniden alinir. Limit Turkiye saatiyle 00:00'da yenilenir; basarisiz/iptal edilmis
gonderimler hakki geri verir. Yalnizca o siparisteki, izinli ve destek suresi devam
eden bolumlerin uyeleri kullanilir. Sure dolunca panel kapanir; kuyruktaki musteri
reaction'lari da gonderilmeden once kontrol edilir. Eski siparisler otomatik acilmaz.

Kontroller: `node --test server/customer-order-reactions.test.mjs`.

## EasyPanel servis rolleri

Ayni image iki ayri EasyPanel App servisinde calistirilabilir:

- `plcp-dc`: `SERVICE_ROLE=web` — paneli ve API'yi sunar, Discord Onliner Gateway baglantisi acmaz.
- `plcp-onliner`: `SERVICE_ROLE=onliner` — yalnizca Discord Onliner worker'ini calistirir, domain gerektirmez.
- `SERVICE_ROLE=all`: yerel gelistirme icin iki rolu ayni process'te calistirir.

Iki servis ayni PostgreSQL baglanti ve sifreleme ortam degiskenlerini kullanmalidir. Onliner servisi
tek replica olarak calistirilmalidir. PostgreSQL advisory lock ikinci worker'in ayni hesaplari
baglamasini engeller. Ayarlar, runtime durumu ve loglar ortak PostgreSQL uzerinden senkronize edilir.

## Salta7 Boosts

Salta7 boost siparislerinde **Humanize all** ve siparis olustururken secilen
Humanizer paketi Salta7 Humanize aracini kullanir; siparis proxylerini okumaz veya
gondermez. Paketlerdeki avatar, display name, bio, pronouns ve HypeSquad degerleri
uygulanir. Username desteklenmedigi icin atlanir ve hesap sonucunda acikca belirtilir;
yalniz Username iceren paketler gorev baslatilmadan reddedilir. Kabul edilen gorev
kimlikleri kaydedilir, kesintiden sonra ayni gorevler sorgulanir ve otomatik yeniden
gonderim yapilmaz. Dcord ve bagimsiz Humanizer mevcut yollarini kullanmaya devam eder.
Siparis detayindaki **Retry failed** ayni kayitli paketle yalnizca kesin olarak
basarisiz Humanizer hesaplarini yeniden dener. Basarili ve Partial satirlar korunur;
calisan/belirsiz gorevler, degisen hesaplar ve eski ya da eszamanli retry istekleri reddedilir.

Musteri Monitor ekraninda token satirlari korunur; token ve saglayici degerleri
`***` ile maskelenir. **Humanize all**, **Choose pack / Custom all** secenekleri bulunan bir modal acar.
Paketlerde resim, isim, bio ve diger desteklenen alanlarin adetleri gorunur;
paket icerikleri public API ile paylasilmaz. **Custom all** girilen alanlari ve
avatari siparisin tum hesaplarina uygular. Her
tokenin **Custom humanize** modali yalniz o hesabin display name, bio, pronouns,
HypeSquad ve avatarini degistirir. Avatar PNG/JPG/WEBP/GIF dosyasi olarak en fazla
1 MB yuklenir; surukle-birak, tiklama/klavye secimi, canli profil onizlemesi ve kaldirma vardir.
Gorsel en fazla 4096x4096 piksel ve 100 karedir; toplam cozumlenmis piksel sayisi 32 MP ile sinirlidir.
Sunucu Sharp ile gercek dosyayi cozer, en fazla 512x512 boyutunda metadata temizlenmis bir raster olarak yeniden kodlar; GIF animasyonu korunur.
Islem suresi 5 saniye ve ayni anda cozumlenen gorsel sayisi 2 ile sinirlidir. SVG, bozuk dosya ve uzak avatar URL/asset girisi kabul edilmez.
Monitor'de avatar iceren istekler IP basina kayan 60 saniyede 10 denemeyle sinirlidir;
hatali yuklemeler ve kayitli avatarla Retry failed ayni butceyi kullanir. Limit asiminda
gorsel islenmeden HTTP 429 ve saniye cinsinden `Retry-After` doner. Metin guncellemeleri
ve durum/paket sorgulari bu limite dahil degildir. IPv4 ve IPv4-mapped IPv6 ayni sayaci,
IPv6 adresleri /64 ag butcesini kullanir. IP, mevcut tek proxy guven ayariyla Express
`req.ip` uzerinden okunur; dis proxy istemci IP'sini dogru iletmeli ve API'ye dogrudan
erisim kapali olmalidir. Sayac web sureci bellegindedir; restartta sifirlanir ve ayri
web replikalari arasinda paylasilmaz.
Kontroller: `node --test server/humanizer-avatar-rate-limit.test.mjs server/public-boost-humanizer.test.mjs server/humanizer-avatar.test.mjs tools/humanizer-avatar-upload.test.mjs`.
Diger hesaplara gorev gonderilmez; Retry failed ve kesinti sonrasi devam ayni
hesap kapsaminda kalir. Public API gercek hesap bilgilerini, saglayici adini,
yuklenen resim verisini ve ham servis hatalarini dondurmez.
Monitor'de yalnizca basarili Humanizer hesaplari tekrar gonderilemez; Partial hesaplar
Custom humanize ile yeniden duzenlenebilir. En az bir
hesap basariyla humanize edilmisse Humanize all kapanir; henuz kullanilmamis hesaplarin Custom
humanize aksiyonu ve basarisiz hesaplarin Retry failed hakki korunur. Tum hesaplar
tamamlaninca yeni istekler kapanir. Kural kayitli sonuclardan okunur ve public API'de
de uygulanir; sayfa yenilemek veya guncel job ID ile dogrudan istek atmak hakki yenilemez.

- Settings > Connections altinda Salta7 API key dogrulanip sifreli saklanir. Check yalnizca `/balance` okur.
- Create > Boosts > Boost service seciminden Dcord veya Salta7 secilir. Yeni siparislerde varsayilan Salta7'dir; Dcord elle secilebilir.
- Salta7 mevcut Boost Stock tokenlarini `/task/create` ile kullanir; saglayici stogundan satin alma yapmaz, proxy gondermez ve Dcord'un tek kullanimlik proxylerini tuketmez.
- `/task/status` ve `/task/items` ile gercek 0/1/2 boost sonuclari izlenir. Kabul edilen job ID kaydedilir; sorgu kesilirse ayni job sorgulanir.
- Paralel Boost iscilerinden biri hata alsa da diger kabul/islem cevaplari bitmeden siparis kilidi acilmaz. Gecici ilerleme kaydi hatasi sonraki kayitlari engellemez; saglayici sonucu, kullanim gecmisi yazimindan once korunur. Gonderim oncesi yerel hazirlik hatalari kuyrukta kalir.
- POST sonucu belirsiz ve job ID yoksa token otomatik tekrar gonderilmez; saglayici uzerinden manuel dogrulama gerekir. Kabul edilmis veya belirsiz gorevde tokeni stoga iade/replacement engellenir.
- Eski boost route/provider/result alanlari uyumluluk icin korunur; `boostProvider: "salta7"` saglayiciyi secer. Bu alan bulunmayan eski siparisler Dcord ile devam eder.
- API referansi: https://salta7.store/api. Canli gorev acmak tokenlari Salta7'ye gonderir ve Salta7 bakiyesini kullanabilir.

## Dcord Boosts

- Siparisler yerel token stokundan token ayirir; her token 2x boost olarak sayilir.
- Normal 1/3 aylik stokta her token icin tek kullanimlik proxy listesinden bir proxy rezerve edilir.
- Rotating stok kendi sabit proxy havuzunu kullanir; hesap-proxy eslesmesi sonraki siparislerde korunur.
- `host:port:user:pass` girdileri `user:pass@host:port` formatina donusturulur.
- Dcord endpointi su ortam degiskenleriyle ayarlanabilir:
  - `DCORD_API_BASE_URL`
  - `DCORD_TASK_CREATE_PATH`
  - `DCORD_TASK_STATUS_PATH`
  - `DCORD_USER_AGENT`
  - `DCORD_WGET_FALLBACK`
  - `DCORD_REQUEST_TIMEOUT_MS`
  - `DCORD_PROXY_CHECK_URL`
  - `DCORD_PROXY_CHECK_TIMEOUT_MS`
  - `DCORD_TASK_POLL_INTERVAL_MS`
  - `DCORD_TASK_MAX_WAIT_MS`
  - `DCORD_RETRY_BASE_MS`
  - `DCORD_RETRY_MAX_MS`
  - `DCORD_MAX_RETRY_ATTEMPTS`

## Rotating Boost Stock

Boost Stock includes a separate **Rotating stock** inventory. Existing 1-month and
3-month inventories keep their usual order flow. Use **Transfer stock**, choose
**1 month** or **3 month** and how many accounts to transfer, then select **Rotating** when creating
an order. Selecting Rotating automatically selects Salta7 and disables Dcord.
New Rotating orders support
Salta7 only; regular-stock provider choices and existing saved orders are unchanged.
An attached section opens at the bottom of the card with four adjacent choices:
7 / 14 / 30 / Custom (default 30). Type whole days from 7 to 87 directly into the fourth Custom box; it does not open another field. Transferred accounts are removed from the chosen source inventory in the same database
transaction. Each account retains its source subscription: 1 month starts a 30-day clock and 3 month starts a 90-day clock on its first order assignment;
time spent unassigned in stock does not consume it. Later assignments do not reset
the clock. No expiry date or token entry is required.
Each account supplies two boosts to one order at a time. Reservations are protected
by a PostgreSQL transaction lock; the inventory and assignment history are encrypted
in `app_settings`, so no additional migration is required.

Accounts need the selected service period plus a 3-day buffer remaining.
Fresh 1-month accounts can cover up to 27 delivery days; 3-month accounts up to 87.
Capacity, reservation and replacement exclude accounts that cannot cover the chosen
period, including unused 1-month accounts for the default 30-day delivery. Existing
Rotating records without a source subscription remain 3-month accounts.
The customer period starts when delivery succeeds. Accounts move through Available,
Reserved, In use, and Insufficient time / expired. When the saved customer period
ends, the previous assignment is archived and the account automatically returns to
Available if at least 10 subscription days remain (the 7-day minimum plus buffer);
otherwise it is retired. Availability and reservation still check the full chosen
period, so an account eligible for 7 days may be unavailable for 30 days. Accounts
previously retired only by the old 33-day threshold are reconsidered for shorter
orders. Legacy orders without a saved day period keep 30 days; existing assignment
end times and the original 90-day subscription clock remain unchanged. No
manual approval is required. This updates inventory availability only; it does not
remove or transfer boosts in Discord.

The panel refreshes every 30 seconds; reservations also reconcile elapsed periods.
Failed or uncertain deliveries are kept separate as delivery issues until resolved;
they are not treated as successfully completed customer periods.
Checking such an account releases it back to Available when the fresh result is
Valid and its saved delivery definitively completed with zero boosts. This also
recovers stale Reserved labels. Pending/uncertain tasks and current customer
deliveries keep their assignments; Nitro expiry and order history stay intact.
Accounts with insufficient subscription time retain the expired/low-time status.
Run lifecycle checks with `node --test server/rotating-boost-stock.test.mjs`.

For a one-off test on an existing order's delivered Rotating accounts, run these from the project
directory with the application's database and admin-password environment loaded:

Deploy the version containing this tool first. The Docker runtime copies the
maintenance command to `/app/tools/set-rotating-order-duration.mjs`; older running
containers do not contain it.

```sh
node tools/set-rotating-order-duration.mjs --order ORDER_ID --days 7
node tools/set-rotating-order-duration.mjs --order ORDER_ID --days 7 --apply
```

The first command previews account IDs, new delivery end times and resulting
statuses without saving. The second atomically changes that order and its current
In use assignments. End times use each account's original successful delivery time
plus seven days. Elapsed assignments move into history and become Available when
their remaining Nitro subscription permits it. The token subscription clock,
unrelated orders and the default duration stay unchanged. This maintenance command
does not require the order's overall status to be COMPLETED. Pending/uncertain tasks
and assignments no longer attached to the order are rejected. Run this tool on the
server; it does not load `.env` automatically (use `node --env-file=.env tools/...`
when the app's environment is stored there).

Rotating inventory has its own **Fixed proxies** panel. Add proxies there, one per
line (`user:pass@host:port` or `host:port:user:pass`). On first delivery, a proxy
binds to the account and is saved in encrypted inventory. Later orders and
replacement deliveries use that account's same proxy; it is never consumed or
returned to the one-time pool. Existing account bindings are recovered from
the current or most recent saved order's token/proxy assignment when available.
New accounts require an unassigned fixed proxy; an insufficient pool leaves both
account reservations and subscription clocks unchanged. Saving proxies appends
and deduplicates without removing existing bindings. The session-protected admin
proxy panel displays complete saved proxy URLs, including authentication, for
review and copying. Account inventory responses retain endpoint-only labels.

## Members OAuth

Discord uygulamasinda `identify guilds.join` kapsamli OAuth yetkisi kullanilir. Access token,
refresh token ve yeniden kullanilmasi gereken hesap tokenlari PostgreSQL'de sifreli saklanir.

Discord Developer Portal OAuth2 redirect adresi:

```text
https://your-domain.example/api/community/oauth/callback
```

Bot hedef sunucuda bulunmali ve Add Guild Member islemi icin gerekli izinlere sahip olmalidir.
Apply-to-Join otomasyonu `EXPERIMENTAL_JOIN_ENABLED` ile kontrol edilir.

## Onliner

Onliner hesaplari merkezi proxy havuzundan en az kullanilan saglikli proxy'yi otomatik alir.
Basarisiz proxyler gecici cooldown'a girer. Hesap bazinda Rich Presence kapatilabilir ve proxy
manuel olarak degistirilebilir.

## Bots Onliner

Settings > Bots altindaki **Bot proxies**, yalnizca teslimat botlarinin kullandigi
ayri proxy havuzunu duzenler. Satirdaki anten botu baglar; kirmizi Power butonu
Disconnect yapar. Botlar online ve bos aktiviteyle baglanir; Rich Presence yoktur.
Live / Starting / Retrying / Failed / Offline durumu uc saniyede bir yenilenir.
Bot hatalari durum etiketinin tooltipinde gosterilir; durum okunamazsa Unknown gorunur.

Bot Gateway motoru panel servisinde (SERVICE_ROLE=web veya all) calisir. Uye
Onliner worker'ini, uyelerin Gateway payload'ini, profil ayarlarini veya proxy
havuzunu okumaz/degistirmez. Uye Onliner'ini redeploy/restart etmek gerekmez;
yalnizca panel servisinin guncellenmesi Bots motorunu devreye alir. Yeni servis
ve ortam degiskeni gerekmez. Mevcut Onliner'daki eski bot profilleri otomatik
tasinmaz veya silinmez; bu motorun kendi listesi baslangicta bostur.

Bot hesaplari bots_onliner_accounts, durumlari bots_onliner_runtime tablosunda;
proxy havuzu bots_onliner_proxies ayarinda sifreli saklanir. Ayri PostgreSQL
advisory lock, birden fazla panel instance'inin ayni botlari baglamasini engeller.
Kayitli proxy korunur; havuzdan cikarilirsa yalnizca ilgili bot baska bir bot
proxy'sine gecirilir. Botlar bagliyken havuz tamamen temizlenemez. Disconnect
botun kendi profilini kaldirir; uye stoklari ve siparis atamalari korunur.

Bot eklenmesini bekleyen Members siparisleri atanmis botun Gateway oturumunu
dinler. Bot hedef sunucuya eristiginde gelen `GUILD_CREATE` olayi teslimati
sunucu sirasina alir. Monitor'un acik olmasi gerekmez. Sistem botun eklenip
eklenmedigini kontrol etmek icin Discord'a periyodik REST sorgusu gondermez.
Var olan Bots Onliner oturumu yeniden kullanilir. Gecici teslimat oturumlari
varsa Bot proxies havuzunu kullanir. Havuz bossa dogrudan Gateway'e baglanir.

Kontroller: `node --test server/bots-onliner.test.mjs tools/bot-onliner-controls.test.mjs`.

Gerekli ortam degiskenleri `.env.example` dosyasinda listelenmistir.
