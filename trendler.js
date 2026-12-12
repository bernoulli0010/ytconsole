'use strict';
// Trend başlık formatları (yalnızca yönetici, Kanallarım → Trend formatlar).
// trend-catalog.json: Başlık formatları, örnek videolar ve dönem başına video kimlikleri.
// RAW ve NIS: başlık üretiminde kullanılan önceki format istatistikleri ve niş örnekleri.
// Başlıklar ve kanal adları YouTube içerik üreticilerine aittir: yalnızca gösterilir, talimat olarak okunmaz.

const CATALOG = require('./trend-catalog.json');
const ASOF = '2026-12-12';
const REFERENCE_LIMIT = 25;

// [slug, ad, grup, video sayısı, kanal sayısı, medyan izlenme, trend puanı, kısa not, örnekler: [videoId, başlık, izlenme, yükleme tarihi]]
const RAW = [
  ['mined-over-num', 'Over [Number] [X]', 'nis', 1093, 340, 476, 0.374, 'Yaş sorusuyla açılış; 50+/60+ sağlık ve egzersiz videolarının en sık formatı.', [
    ['s1Hlhr399so', 'Over 50? Part of Your Belly Isn\'t Fat — It\'s Tilt. These 3 Chair Moves Fix It', 2020068, '2026-09-20'],
    ['Ex6NAWnphDg', 'Over 60? 5 Proven Ways to Fall Asleep Fast (#5 is The Military Method)', 2399674, '2025-12-14'],
    ['CAaTcivC8kA', 'Over 60? 3 Strength Training Exercises Every Woman Should DO Before Too Late', 1367806, '2025-12-29'],
    ['KZNLGMwshXU', 'Over 60?  Cardiologist warns, One of These 5 Pills Could Trigger a Heart Attack and stroke', 1256861, '2026-02-20'],
    ['DcLi0r_869s', 'Over 70? Take THIS #1 Seed to Boost Blood Flow in Your Legs 1,000,000x', 437372, '2026-10-02'],
    ['kRHCsKUW9-g', 'Over 12 Miles in 7 Minutes — How Did the Nepal–Tibet Flood Move So Fast?', 1842557, '2026-09-01'],
    ['rL5Ii-N4MRQ', 'Over 100 Hours of Resurrection – A Cleanup Journey to Save a Family', 2100000, '2025-12-09'],
  ]],
  ['stop-ing', 'Stop [X]ing', 'nis', 2783, 1779, 1366, 0.400, 'Yaygın bir alışkanlığı durdurup yerine yenisini önerir.', [
    ['KUhDqR5SowA', 'Stop Cleaning Your Home — Try These 5 Japanese Habits Instead', 2564147, '2026-07-11'],
    ['jMmHgR4qXh0', 'Stop Wasting Vegetables — 15 You Can Freeze Raw (No Blanching)', 438755, '2026-11-18'],
    ['t0hNsS4k-jo', 'Stop Making Scrambled Eggs Wrong — Every Chef Secret for Perfect Scrambled Eggs Every Time', 1300000, '2026-10-10'],
    ['tkMl9zoCwFc', 'Stop Frying Chicken Wings the Old Way! Here\'s a simple Italian oven trick that not everyone knows!', 1318785, '2026-10-21'],
    ['CbnXXl82K_Y', 'Stop Frying Eggs the Old Way! A 5 Star Chef Taught Me This Amazing Egg Trick! KITCHEN DAILY', 1627797, '2026-09-20'],
    ['jIIoRQZFMPg', 'Stop boiling and frying eggs!  – This is the perfect poached egg recipe for beginners | Kitchen tips', 5482148, '2026-01-10'],
    ['zotjDT1YVDI', 'STOP Posting Your Horrible Husbands', 5800000, '2026-02-25'],
  ]],
  ['mined-what-happens', 'What Happens [X]', 'nis', 1305, 855, 1000, 0.424, 'Bir alışkanlığın ya da olayın sonucunu merak ettirir.', [
    ['DVlhy4-MRtg', 'What Happens To Your Body When You Eat Once A Day (Hour By Hour)', 7938190, '2026-01-29'],
    ['j1Vk6Y-23CY', 'What happens when you talk to AI?', 6000000, '2026-08-24'],
    ['6CjvnypCYsE', 'What Happens When 1,000,000 Physics Particles Overload The Engine?', 1993340, '2026-09-02'],
    ['QvXISXA06TM', 'What Happens When a Wasp Comes Home but Its Nest Is Gone?', 1525631, '2026-09-26'],
    ['oBKrR3i6jWM', 'What Happens Inside an AI Chip When You Ask a Question', 1208130, '2026-10-07'],
    ['jBsPzhsugRQ', 'What Happens to a Cockroach After You Flush It?', 855405, '2026-10-29'],
    ['KAShgGJFpdI', 'What Happens in the Last Hour of a Long Flight Before You Land', 126000, '2026-12-04'],
  ]],
  ['i-tried', 'I Tried [X]', 'nis', 929, 778, 2100, 0.398, 'Birinci ağızdan deneme; sonuç başlıkta ipucu olarak kalır.', [
    ['uwxEb8i9Hmc', 'I Tried A 100 Hour Dopamine Detox, It Fixed My Brain', 3942439, '2026-04-05'],
    ['PlU-W15AlY0', 'I TRIED COOL FITNESS GADGETS', 5200000, '2025-12-09'],
    ['baqsoqqJCuE', 'I TRIED GADGETS UNDER ₹500 FROM DEODAP', 7500000, '2026-03-14'],
    ['CK5wJTbbcas', 'I TRIED ₹12,00,000 HUMAN ROBOT', 5900000, '2026-03-14'],
    ['l1bSUgApZ54', 'We Tried to Look Better in Our Passport Photos... BIG Mistake! I Slow English Story (A2)', 699378, '2026-10-25'],
  ]],
  ['trend-who-really-makes', 'Who Really Makes [X]', 'yukselen', 46, 16, 6637, 0.583, 'Bilinen bir markanın arkasındaki gerçek üreticiyi sorar; seri hâlinde çalışıyor.', [
    ['EdP2WNwvQxs', 'Who Really Makes Aldi’s Chocolate? The Answer Will Shock You', 461236, '2026-11-19'],
    ['dGBQoYf9cw4', 'Who Really Makes Hercules Tools for Harbor Freight – The Answer May Surprise You', 376291, '2026-10-13'],
    ['QByG5E5q8Ck', 'Who Really Makes Harbor Freight’s ICON Tools? The Answer May Surprise You', 341538, '2026-10-21'],
    ['u4nMMg8I9EU', 'Who Really Makes Engines for Toyota – The Answer May Surprise You', 302456, '2026-11-17'],
    ['EbALEvq3qx0', 'Who Really Makes Ready MEALS for M&S, Tesco & Aldi - The Answer May Surprise You', 141000, '2026-11-25'],
    ['Ucv5fextH8g', 'Who Really Makes Canadian Tire’s MotoMaster Tires? The Answer May Surprise You', 111548, '2026-10-21'],
    ['BpZlOTN3yUU', 'Who Really Makes Engines for Land Rover – The Answer May Surprise You', 103849, '2026-10-30'],
    ['uNlNSJoJVmc', 'Who Really Makes Tim Horton\'s Donuts - The Answer Will SHOCK You!', 80783, '2026-11-18'],
  ]],
  ['trend-suf-actually-is', '[X] Actually Is', 'yukselen', 43, 22, 2630, 0.574, 'Uzman bulgusu + "aslında ne olduğu" merakı.', [
    ['id-q1bhqjNU', 'Geologists Just Found Out What Wyoming’s Devils Tower Actually Is', 4000000, '2026-11-09'],
    ['KqJlT3X8Tik', 'Geologists Just Found Out What Turkey’s Göbekli Tepe Actually Is', 196000, '2026-11-08'],
    ['thGyZ9rDZOc', 'Geologists Just Found Out What Puma Punku\'s H-Blocks Actually Is', 158000, '2026-11-10'],
    ['kWPsbkf6b4c', 'Geologists Just Found Out What Arizona\'s Lost Dutchman Mine Actually Is', 156129, '2026-11-13'],
    ['-t9hRk_cZjY', 'Geologists Just Found Out What Idaho\'s Craters of the Moon Actually Is', 129050, '2026-10-14'],
    ['rMtKrsH2EHY', 'Geologists Just Found Out What Japan\'s Yonaguni Monument Actually Is', 128000, '2026-11-24'],
    ['9hgsH4KH7z8', 'Geologists Just Found Out What New Mexico\'s Shiprock Actually Is', 123101, '2026-10-12'],
    ['LIrrDLZTPhE', 'Geologists Just Found Out What Nebraska\'s Chimney Rock Actually Is', 113846, '2026-10-27'],
  ]],
  ['trend-eger-num-645ceb17', 'Eğer [Number] [X]', 'yukselen', 223, 35, 18369, 0.599, 'Türkçe nostalji kurgusu: "Eğer 1979\'da … olsaydın?"', [
    ['HX_a5LZ63q0', 'Eğer 1979\'da Sobalı Bir Evde Kışı Geçirseydin?', 1393949, '2026-11-08'],
    ['StrDniTWFa0', 'Eğer 1964’te Almanya’ya İşçi Olarak Gitseydin?', 1347074, '2026-10-03'],
    ['waC78NqqeeE', 'Eğer 1974\'te Bir Anadolu Köyünde Kumayla Aynı Evde Yaşasaydın ?', 1118200, '2026-10-20'],
    ['FxiSaQkE5Q8', 'Eğer 1950’lerde İstanbul’da Gecekondu Yapsaydın?', 824381, '2026-10-07'],
    ['zA_ud-vhs2I', 'Eğer 1975’te İstanbul’da Apartman Kapıcısı Olsaydın?', 755000, '2026-11-09'],
    ['fMrfe1bPMwc', 'Eğer 80\'lerde Sanayide Çırak Olsaydın?', 728592, '2026-10-13'],
    ['whral6sEw3Q', 'Eğer 1965\'te Görücü Usulü Evlenseydin?', 698463, '2026-10-13'],
    ['Z6GdFjiwTSk', 'Eğer 90\'larda Sanayide Kendi Dükkânını Açsaydın?', 531641, '2026-11-10'],
  ]],
  ['trend-how-are', 'How Are [X]', 'yukselen', 118, 44, 14500, 0.525, 'Bir grubun beklenmedik bir şeyi nasıl başardığını sorar.', [
    ['axqwa60ov5Y', 'How Are Brits Suddenly Affording Brand New BYDs And Jaecoos?!', 626032, '2026-10-17'],
    ['KIaKE9LifKg', 'How Are Americans Affording $600,000 Homes on Average Salaries?', 587000, '2026-10-10'],
    ['WNvat8lcGiI', 'How Are Immigrants Affording $500K Businesses in Miami on $30K Salary?', 409000, '2026-10-10'],
    ['ah_yYUc7rS4', 'How Are Brits Affording Brand New Audis and BMWs on £30k Salaries?', 360104, '2026-09-10'],
    ['_g5VBZgZkFw', 'How Are Aussies Affording Brand New Audis and BMWs on $60,000 Salaries?', 334851, '2026-11-06'],
    ['cpDqWRfBh-A', 'How Are Canadians Affording $90,000 BMWs and Audis on Average Salaries?', 241000, '2026-11-11'],
    ['z9oCDSETSqI', 'How Are Aussies Affording $200k Defenders On Average Wages?', 118149, '2026-11-23'],
    ['2LPdi-MYWFk', 'How Are There So Many Phone Repair Shops In Britain?', 73890, '2026-12-04'],
  ]],
  ['trend-how-did-humans', 'How Did Humans [X]', 'yukselen', 139, 58, 3478, 0.514, 'Bir icadın ya da keşfin kökenini sorar.', [
    ['k2CXi4XPi7U', 'How Did Humans Invent Kings?', 927683, '2026-08-13'],
    ['kzt1bJFL_Ss', 'How Did Humans Invent the Engine?', 860560, '2026-10-21'],
    ['KR6NZbUnY04', 'How Did Humans Discover Uranium?', 505864, '2026-09-27'],
    ['k9g9Q8w_qe4', 'How Did Humans Build the Internet?', 423981, '2026-11-08'],
    ['qtfzTGmO-SQ', 'How Did Humans Invent the Microchip?', 295049, '2026-11-05'],
    ['tMIuNkZxGYs', 'How Did Humans Invent the Graphics Card?', 292038, '2026-11-13'],
    ['nPftd9cEKJ4', 'How Did Humans Find Gasoline?', 254809, '2026-10-23'],
  ]],
  ['trend-num-strange', '[Number] Strange [X]', 'yukselen', 126, 91, 4520, 0.488, 'Sayılı "garip şeyler" listesi, çoğu zaman "aslında akıllıcaydı" dönüşüyle.', [
    ['VMXlP_IZOuU', '11 STRANGE Things ONLY Cats Can See And Hear But You Can\'t!', 1400000, '2026-04-13'],
    ['8i6WhuhQtkU', '150 Strange Things Happening Right Now Around the World | Incredible Moments Caught on Camera', 784000, '2026-10-10'],
    ['g2iA6fvnK7U', '25 Strange Things in an Old Appalachian Bedroom That Had a Brilliant Purpose (Two Were for Quilts)', 724175, '2026-10-16'],
    ['NqGRKvnoUlI', '20 Strange Foods Michael Jackson Ate Behind the Gates of Neverland Ranch', 400363, '2026-11-12'],
    ['kZJBDQw5O-E', '25 Strange Features Built Into Old Farmhouse Kitchens — And What They Were REALLY For', 376000, '2026-11-08'],
    ['gsPrcQlm8QU', '45 STRANGE Things in Old Appalachian Homes That Were Actually BRILLIANT', 361977, '2026-10-18'],
    ['lYsM-YIb6d4', '25 Strange Features on Old American Barns That Had a Brilliant Purpose', 303000, '2026-10-09'],
    ['1qvlT4txTB0', '20 Strange Farmhouse Gadgets — And What They Were REALLY For', 76000, '2026-11-29'],
  ]],
  ['trend-suf-num-sey-c5430676', '[X] [Number] Şey', 'yukselen', 62, 44, 3849, 0.486, 'Türkçe sayılı liste, iki noktalı bağlamla: "… : Unutmak Üzere Olduğunuz 25 Şey".', [
    ['S0kltZctns4', '1985\'te Türkiye\'de Yaşam Böyleydi: Unutmak Üzere Olduğunuz 25 Şey', 617012, '2026-11-20'],
    ['5w_OkiaM6Ng', '80\'lerde Türk Çocukları Böyle Büyürdü: Sadece O Neslin Hatırladığı 25 Şey', 358295, '2026-11-24'],
    ['j4_irev9ojc', 'Daha Ferah Bir Ev İçin: Japonların Evinde Bulundurmadığı 15 Şey', 295160, '2026-07-07'],
    ['karLy9tf0wc', '1970\'lerin Türkiye’sinden Günümüzde Geçerliliğini Yitirmiş 30 Şey', 51862, '2026-10-18'],
    ['5K6DvA7euRc', 'Eski Türkiye\'nin Apartmanlarında Vardı: Başka Hiçbir Yerde Göremeyeceğiniz 21 Şey', 48874, '2026-11-02'],
    ['Z27spv7nyj0', 'Tutumlu Japon Evlerinin Neredeyse HİÇ Para Harcamadığı 10 Şey', 47000, '2026-10-10'],
    ['Q5vL9jipAUs', 'Her Zaman Gizli Tutmanız Gereken 7 Şey | Tao Bilgeliği', 26168, '2026-11-12'],
    ['a4kDH3Q9zZY', '70\'lerde Türk Çocukları Böyle Büyürdü: Artık İzin Vermediğimiz 25 Şey', 15853, '2026-11-19'],
  ]],
  ['vs-comparison', '[X] vs [Y]', 'kalici', 43285, 16892, 1420, 0.389, 'İki şeyi karşı karşıya koyar.', [
    ['WGhj2a-8qkg', 'Rainbow vs Pink 🌈 RUMI MIRA Dress Up Fashion Playset Handmade | DIY Paper Dolls', 15186509, '2026-09-19'],
    ['q-ANvqivX60', 'Zack.D Film Vs Original Videos', 4364379, '2026-11-16'],
    ['KeI8_NFsKFc', 'TVS Family War : Father vs Daughter Over ₹1 8 Lakh Crore Empire | Business Case Study', 3868025, '2026-11-09'],
    ['XzNLrRodkMs', '100 Katmanlar Gida Mücadelesi | Akıllı Aygıtlar vs Hack\'ler', 2725041, '2026-11-28'],
    ['sHSIayzOjnM', 'Leo Learns Junk Food Vs Healthy Food After Sneaking Fridge Snacks! | English Story (A2)', 800027, '2026-12-07'],
  ]],
  ['how-to', 'How To [X]', 'kalici', 16864, 8499, 1531, 0.367, 'Doğrudan sonuç vaat eden nasıl yapılır.', [
    ['Ujdz-hT6lnQ', 'How To Force Your Skinny Arms To Grow', 8014590, '2026-09-04'],
    ['9wlypZ0yr1w', 'How to Date a Russian Girl?! (Zima)', 2215077, '2026-09-29'],
    ['nG_98aA9LHM', 'How to Read a Soldier\'s Career in 3 Seconds', 1137372, '2026-11-02'],
    ['LbZgpJPzSWM', 'How to Make Your Tendons DANGEROUSLY Strong', 834000, '2026-11-08'],
    ['KBqEoo9V1Q4', 'How to Survive When It Rains for 1 Year', 762657, '2026-11-06'],
    ['bmHOPCVWEoE', 'How To FORCE Your Bones To Grow Taller As A Teenager', 450000, '2026-11-25'],
  ]],
  ['top-n', 'Top [Number] [Thing]', 'kalici', 9735, 4371, 1567, 0.363, 'Sıralamalı liste.', [
    ['GBkPYgBPwYY', 'TOP 10 VIRAL PHONK/FUNK 2026 🔥 BRAZILIAN PHONK MIX', 8500000, '2026-04-19'],
    ['8MNsAsxnE8E', 'TOP 50 Tallest People | Height Comparison', 1986344, '2026-09-27'],
    ['ArWtVkHUdDQ', 'Top 10 Crashes From F1 2026', 1010918, '2026-12-06'],
    ['_fgFZTf6scE', 'TOP 30 Best Calming Classical Masterpieces | Beethoven, Chopin, Mozart, Bach...', 558506, '2026-10-28'],
    ['FRkPeHFm9Uw', 'Top 3 Best Teas for Arthritis Pain Relief & Inflammation', 365101, '2026-11-10'],
    ['mSQQlIMsVT0', 'Top 20 Highest G-Force F1 Crashes since 2000', 229939, '2026-11-29'],
  ]],
  ['n-things', '[Number] Things [X]', 'kalici', 5474, 3023, 1800, 0.423, 'Sayılı "şeyler" listesi; yasak, gizli ya da nesil karşılaştırmasıyla güçleniyor.', [
    ['N5F1fNnoiBk', '7 Things German Soldiers Found Strange About the D-Day Landings', 942000, '2026-11-09'],
    ['5PrTBr6io4Y', '25 Things 1970s Kids Could Do by Age 10 That Kids Today Can\'t', 899661, '2026-11-02'],
    ['aqOKWPzpiMQ', '7 Things German Soldiers Found Shocking in Captured American Rations', 650000, '2026-11-27'],
    ['Ued07pzYZIY', '13 Things You Should NEVER Carry in Your Car Trunk in the USA — They\'re ILLEGAL in 2027!', 454000, '2026-11-25'],
  ]],
  ['what-if', 'What If [X]', 'kalici', 5389, 1210, 4400, 0.486, 'Varsayımsal senaryo; kalıcı formatlar içinde medyanı en yüksek olanlardan.', [
    ['pVUgJt1sDmI', 'What If You Were Born as Ghost? | Call of Duty', 6990935, '2026-11-18'],
    ['i6uMvou3VYI', 'What If You Wore 1,000-Pound Weights for 10 Years?', 6357386, '2026-12-05'],
    ['0iBYMwGDin0', 'What If Asteroid Apophis Hit Earth? Scientists Mapped Where It Lands', 6004974, '2026-10-16'],
    ['2TsZSQ77E9o', 'What If You Could See Everyone\'s IQ?', 3725069, '2026-10-30'],
    ['vZ2eX-tIBDI', 'What If You Were Born as CJ? | GTA San Andreas', 2869699, '2026-11-12'],
    ['6nJoDs21DOs', 'What If You Got STUCK in an Elevator With Your CRUSH for 16 HOURS?', 1259864, '2026-12-01'],
    ['FbcEfhhrANM', 'What If You Were Reborn as Your Crush\'s Twin?', 492439, '2026-12-06'],
  ]],
  ['the-most', 'The Most [X]', 'kalici', 4200, 2683, 2176, 0.396, 'Üstünlük sıfatıyla en uç örneği vaat eder.', [
    ['EdGb79QeR_E', 'The Most Hated Cop in America FINALLY Gets Punished — 1 Million Dollar Lawsuit!', 5300447, '2026-08-22'],
    ['Z4P-yQe4M4k', 'The Most Unexplainable Humans in History', 2200000, '2026-09-10'],
    ['5fHYlqS0cDQ', 'The Most Traumatizing Mobile Games Explained In 9 Minutes', 1760393, '2026-11-08'],
    ['xq8RTdYQuHc', 'The Most Horrifying Timescales That The Human Brain Can\'t Process', 1339707, '2026-10-16'],
    ['fwW3XVFrm9c', 'The Most Important Silicon Valley Company You\'ve Never Heard Of', 1058036, '2026-11-02'],
    ['2P87ieWQpRU', 'The Most Controversial Happy Meal Toys Ever Sold', 1032280, '2026-11-27'],
    ['GI_cNBkEc-E', 'The Most Dangerous Breakfast Cereals Ever Sold', 705872, '2026-11-18'],
    ['aZpcAZJIuWA', 'The Most Delicious Spaghetti! Quick and Easy 15-Minute Pasta Recipe for Dinner!', 202391, '2026-12-04'],
  ]],
  ['the-truth-about', 'The Truth About [X]', 'kalici', 8333, 5029, 1030, 0.389, 'Gizlenen ya da yanlış bilinen gerçeği vaat eder.', [
    ['L_iLVojMO18', 'The Truth About the Mother Who Gave Birth to a Dragon | The Monster Mother 4 | Full Fantasy Movie 4K', 5028005, '2026-10-01'],
    ['1wQmoJsrfeQ', 'Amazon Ormanları Gerçekte Ne Kadar Büyük? | İçinde Neler Var?', 2200203, '2026-10-31'],
    ['PLRRlZWnH8Q', 'La VERDAD sobre GREAT VALUE y sus productos: ¿Walmart nos está engañando?', 1000000, '2026-11-25'],
    ['QdSMOMBFceo', 'YENİ ZELANDA: Dünyanın ucunda yaşamanın kimsenin konuşmadığı gerçek bedeli', 657000, '2026-11-17'],
  ]],
  ['explained', '[X] Explained', 'kalici', 7133, 4125, 940, 0.389, 'Konuyu çözümleyen açıklama videosu.', [
    ['GBohOUTAiB8', 'How Camel Wool is Turned into Luxurious Jackets | Factory Process Explained', 3734639, '2026-03-28'],
    ['hJQV-5XhMDs', 'Robot Wars 2: Most Dangerous BattleBots Ever Built Explained', 2468492, '2026-09-29'],
    ['wcsos_xH8pU', 'How a Resistor Actually Works — Ohm\'s Law Explained', 2063160, '2026-08-22'],
    ['wpUFB3UMNgw', 'UNSOLVED Bible Mysteries Explained', 1896295, '2026-09-23'],
    ['AUmtKrnl100', 'What Pochettino Finally Changed at Man United Explained', 75000, '2026-12-07'],
  ]],
  ['from-x-to-y', 'From [X] to [Y]', 'kalici', 2748, 2087, 790, 0.384, 'Başlangıçtan sona dönüşüm.', [
    ['KFtsDMnyRxU', 'From A Rusty Saw Blade To A Kitchen Hatchet (it\'ll Chop Through Anything!)', 12988402, '2026-09-21'],
    ['py1kQIBjK44', 'From Foundation to Mega Bridge: Complete Construction Process Over the Nile River', 5227035, '2026-03-21'],
    ['3mIKlueihuQ', 'From Cobra Skin to Luxury Wallets & Belts 😱 | Inside a Giant Handmade Leather Workshop', 3300000, '2026-11-24'],
    ['y2cGSh98W9o', 'From Banana Leaves to Black Rubber Tires | Inside an Incredible Mega Factory', 2000000, '2026-09-09'],
    ['tffvolxtukQ', 'From the Most Harmless House Spider to the One That Can Bite Through Your Shoe', 799102, '2026-10-07'],
    ['hjD8MtlHmd0', 'From the Cutest Snake in Your Yard to the One That Kills 25,000 a Year', 391008, '2026-11-13'],
  ]],
];

const GROUPS = {
  nis: 'Nişine yakın',
  yukselen: 'Yükselen',
  kalici: 'Kalıcı formatlar',
  diger: 'Diğer formatlar',
};

// Kanallarımın nişi (40+/50+/60+ fitness ve sağlık): kendi kanalının normalinin çok üstünde izlenen videolar.
// [videoId, başlık, izlenme, yükleme, kat (izlenme / kanal medyanı), kanal]
const NIS = {
  slug: 'nis',
  name: '50+ fitness ve sağlık: kanal ortalamasını katlayanlar',
  note: 'Kanallarımla aynı nişte, kendi kanalının normal izlenmesinin onlarca-yüzlerce katını alan videolar.',
  videos: [
    ['s1Hlhr399so', 'Over 50? Part of Your Belly Isn\'t Fat — It\'s Tilt. These 3 Chair Moves Fix It', 2020068, '2026-09-20', 786, 'Long Life Lab'],
    ['TdCi2DW5-7E', 'Over 50? 3 Essential Glute Exercises to Protect Joints & Build Strength!', 1118908, '2026-04-21', 718, 'Wellness Fix +'],
    ['AZEvHa16rC8', 'Over 65? 3 Essential Exercises to Quickly Build Stronger Glutes!', 346067, '2026-05-09', 402, 'Senior Fit'],
    ['69JkUeS1bFE', '5 things I stopped doing to lose menopause belly fat fast', 234798, '2026-03-06', 259, 'Midlife Fit Body & Mind'],
    ['xN32mPNm1So', 'Over 60? 5 Essential Exercises to Quickly Build Stronger Glutes | Senior Moves', 959000, '2026-02-11', 223, 'Senior Moves'],
    ['0fCQTR567us', 'I Tried Creatine at 77... I Never Expected This', 239605, '2026-06-25', 189, 'Aging Strong'],
    ['LIhU2eV4-rI', 'Over 60? 4 Glute Exercises Are Better Than Squats | Senior Moves', 607000, '2026-02-11', 141, 'Senior Moves'],
    ['4uDwhW47Jv8', '3 Bed Exercises That Target Deep Belly Fat After 50', 295072, '2026-06-02', 115, 'Long Life Lab'],
    ['8CbvNH7VSqg', 'It\'s Weird, But These 5 Holds Make You Feel Decades Younger', 286000, '2026-10-22', 89, 'Strength Mode'],
    ['AQ4NxjUCL5w', '6 Hidden Triggers of Sudden Decline After 70 (Don\'t Ignore These)', 1855058, '2026-10-28', 72, 'Liesa Harte, M.D.'],
    ['PxQmFT3QEkM', 'I Replaced Stretching With These 5 Isometric Holds', 229385, '2026-09-25', 72, 'Strength Mode'],
    ['MgWYf2_azz8', '5 Power Exercises for Osteoporosis (No Jumping Required)', 63398, '2026-07-01', 50, 'Confident Steps For Life'],
    ['WL6VSc5XQ-8', '5 Mobility Exercises That Fix 95% of Your Problems', 3802688, '2026-04-30', 46, 'Oscar Moves'],
    ['0SbA8xNfAe4', 'What Happens When You Start Eating Cashews Every Day!', 198461, '2026-04-03', 38, 'Grand Life Health'],
    ['CmWaIBL_1-s', 'Once You Turn 70 — Stop These 5 Habits Before It\'s Too Late | Senior health', 477732, '2026-08-19', 38, 'Aging with Wisdom'],
    ['go165bZZE2c', '1 Exercise to Fix “Old Person” Posture (Hunched Posture)', 426000, '2026-05-03', 22, 'Dr. Jon Saunders'],
    ['HqjqetlJwg8', 'After 70... These 7 Things Are A WASTE Of Time', 277969, '2026-10-09', 22, 'Aging with Wisdom'],
    ['5-eQ3_6T458', 'It\'s Boring, But It Fixes 95% of Your Stiffness', 802113, '2026-06-01', 10, 'Oscar Moves'],
  ],
};

// [X], [Y], [Thing] ve [Topic] serbest metin; [Number] sayı, [Year] dört basamaklı yıl.
// Kalıp sabit sözle başlıyorsa ("How To [X]") başlığın devamı serbesttir; yer tutucuyla başlıyorsa ("[X] Explained")
// sabit söz sonda olmalı, yalnızca " | Kanal" ya da "(…)" gibi bir eklenti gelebilir.
function patternSource(name) {
  const parts = String(name).split(/(\[(?:X|Y|Thing|Topic|Number|Year)\])/);
  const word = '(?![\\p{L}\\p{N}])';
  let src = '';
  parts.forEach((p, i) => {
    if (!p) return;
    if (p === '[Number]') { src += '\\d[\\d.,]*'; return; }
    if (p === '[Year]') { src += '\\d{4}(?!\\d)'; return; }
    if (/^\[(X|Y|Thing|Topic)\]$/.test(p)) {
      src += /^\p{L}/u.test(parts[i + 1] || '') ? '\\S*?' : '.+?';
      return;
    }
    if (!p.trim()) { src += '[\\s\\p{P}]+'; return; }
    const lead = /^\s/.test(p) ? '[\\s\\p{P}]*\\s' : '';
    const fixed = p.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    src += lead + fixed + (/\p{L}$/u.test(p.trim()) ? word : '') + (/\s$/.test(p) ? '\\s+' : '');
  });
  const prefix = !/^\[/.test(String(name).trim());
  return '^\\s*[¿¡]?' + src + (prefix ? '' : '(?:\\s*[|()\\[\\]–—:!?.,-].*)?\\s*$');
}

const example = ([id, title, views, date, channel, duration]) => ({ id, title, views, date, channel, duration });
const previous = new Map(RAW.map(([slug, name, group, videos, channels, median, trend, note, examples]) => [slug, {
  slug, name, group, videos, channels, median, trend, note, re: patternSource(name),
  examples: examples.map(example),
}]));
const FORMATS = CATALOG.map(([slug, name, videos, periodVideoIds]) => {
  const curated = previous.get(slug);
  previous.delete(slug);
  const examples = new Map((curated?.examples || []).map((video) => [video.id, video]));
  for (const row of videos) {
    const video = example(row);
    const existing = examples.get(video.id);
    examples.set(video.id, existing ? { ...existing, channel: video.channel, duration: video.duration } : video);
  }
  return {
    group: 'diger', ...curated, slug, name, re: patternSource(name),
    examples: [...examples.values()].sort((a, b) => b.views - a.views),
    periodVideoIds,
  };
});
FORMATS.push(...previous.values());
const NICHE = { ...NIS, videos: NIS.videos.map(([id, title, views, date, ratio, channel]) => ({ id, title, views, date, ratio, channel })) };
const SLUGS = new Set([NICHE.slug, ...FORMATS.map((f) => f.slug)]);
const MATCHERS = FORMATS.map((format) => ({ format, re: new RegExp(format.re, 'iu') }))
  .sort((a, b) => b.format.name.length - a.format.name.length);
const BY_SLUG = new Map(FORMATS.map((format) => [format.slug, format]));

// Bir başlığın uyduğu formatlar (en dar kalıp önce)
function match(title) {
  const t = String(title || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) return [];
  return MATCHERS.filter(({ re }) => re.test(t)).map(({ format }) => format.slug);
}

const num = (n) => Number(n).toLocaleString('tr-TR');
// Başlık üretme komutuna eklenecek referans bölümü; geçersiz kısaltmalar atılır
function promptBlock(slugs) {
  const want = [...new Set((Array.isArray(slugs) ? slugs : []).map(String))].filter((s) => SLUGS.has(s)).slice(0, REFERENCE_LIMIT);
  if (!want.length) return '';
  const lines = [];
  for (const s of want) {
    if (s === NICHE.slug) {
      lines.push(`- Nişteki öne çıkanlar (kendi kanalının normalinin kaç katı izlendiği parantezde):\n${NICHE.videos.slice(0, 12).map((v) => `  · "${v.title}" (${v.ratio} kat)`).join('\n')}`);
      continue;
    }
    const f = BY_SLUG.get(s);
    const stats = f.videos == null ? '' : ` — ${num(f.videos)} video, medyan ${num(f.median)} izlenme`;
    const examples = f.examples.slice(0, 3).map((v) => `  · "${v.title}" (${num(v.views)} izlenme)`).join('\n');
    lines.push(`- ${f.name}${stats}${examples ? `\n${examples}` : ''}`);
  }
  return `Referans alınacak trend başlık formatları (${ASOF}). Formatı yapı olarak kullan, örnekleri kopyalama; kanalın konusuna ve başlık diline uyarla. Örneklerdeki abartılı sağlık vaatlerini, uydurma uzman onaylarını ve "| Kanal Adı" eklerini taşıma:
${lines.join('\n')}
`;
}

module.exports = { ASOF, GROUPS, FORMATS, NICHE, SLUGS, REFERENCE_LIMIT, patternSource, match, promptBlock };
