/* =====================================================================
   QuizGamer – leaderboard bot seeder
   ---------------------------------------------------------------------
   node seed-bots.js --dry-run    show what would happen, writes nothing
   node seed-bots.js              create / overwrite all bots
   node seed-bots.js --remove     remove all bots (add --dry-run to preview)
   Add --yes to skip the "are you sure" question.

   Needs:  npm i firebase-admin
           avatars.txt and serviceAccountKey.json next to this file

   What a bot is:
     users/bot_001 ... bot_NNN   (isBot: true)   -> so usernames are reserved,
                                                   recomputeRanks sees them
     entries with uid "bot_..." inside lbTop/*    -> the actual leaderboard rows
   Real players' entries are never touched or pushed out by this script.
   Same SEED + same settings = exactly the same bots every run.
   ===================================================================== */
"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const admin = require("firebase-admin");
const serviceAccount = require(path.join(__dirname, "serviceAccountKey.json"));

// ───────────── SETTINGS (edit freely) ─────────────
const SEED = 20261104;               // change it to get a completely new set of bots
const POOL_SIZE = 1326;               // total bots. Your names first, the rest are generated
const BOT_PREFIX = "bot_";           // uid prefix, this is how bots are recognised
const TIERS = [1, 2, 3, 4];          // add 5 when it exists
const TOTAL_RANGE = [6542, 1504431];  // total score of the whole bot pool
const HIGHSCORE_RANGE = [342, 514]; // Tier 1 tail start and top-100 ceiling; tier and Unlimited scales apply on top
const HIGHSCORE_BOTTOM = 110;         // Tier 1 Highscore floor at the bottom of the full ranking
const UNLIM_FACTOR = 1.2;              // unlimited lists ≈ highscore range x this (±8 % jitter)

// The topic ids as they are written in the db (ids of your question banks / lbTop boardIds).
const TOPICS = ["science", "history", "food", "animals", "cars", "puzzle", "maze", "pattern", "music", "biology", "geo&travel", "movies", "literature", "math", "sports"];
const NON_MATH_TOPICS = TOPICS.filter((topic) => topic !== "math");

// Season specials: only a Tier 3 board each, no level requirement (like in the game).
const SEASON_TOPICS = ["winter"]; // ADD "SPRING" AND THE OTHERS HERE WHEN THEIR QUESTIONS EXIST, THEN RE-RUN.
const SEASON_TIER = 3;
const MATH_FAV_TOPIC_CHANCE = 1 / 30;

// ───────────── COPIED FROM functions/index.js (keep in sync) ─────────────
const TOP_N = 100;

// Map Tier (game level) to required User Level
const TIER_REQUIREMENTS = {
  1: 1,   // Tier 1 -> Player Lvl 1
  2: 10,  // Tier 2 -> Player Lvl 10
  3: 20,  // Tier 3 -> Player Lvl 20
  4: 25   // Tier 4 -> Player Lvl 25
};
// Score multiplier per Tier (game level). Tier 1 = no bonus.
const TIER_MULTIPLIERS = {
  1: 1.0,
  2: 1.5,
  3: 2.0,
  4: 2.5,
  5: 3.3   // prepared, there is no Tier 5 yet
};

function validateUsernameServer(rawName) {
  rawName = rawName.normalize("NFC");
  const errors = [];
  const letterCount = (rawName.match(/\p{L}/gu) || []).length;
  if (rawName.length < 1 || letterCount < 1) errors.push("Minimum 1 letter");
  if ([...rawName].length > 14) errors.push("Maximum 14 characters");
  if (/ {2,}/.test(rawName)) errors.push("Only single spaces between words");
  const invalidCharRegex = /[^\p{L}\p{M}0-9\-_. ]|(?:^|[^\p{L}\p{M}])\p{M}/u;
  const repeatedSeparatorRegex = /([_.-])\1/;
  if (invalidCharRegex.test(rawName)) errors.push("Oops, invalid character");
  if (repeatedSeparatorRegex.test(rawName)) {
    errors.push("Oops, don't repeat ., _, or - in a row");
  }
  return errors;
}

const PIC_REGEX = /^https:\/\/cdn\.prod\.website-files\.com\/693d8d6b18be20357a9cf397\/[A-Za-z0-9_.-]+\.webp$/;

// Cumulative threshold: level N requires sum of 1024*1 + 1024*2 + ... + 1024*(N-1).
// Keep this copy in sync with functions/index.js and recalc-levels.js.
function levelCost(level) {
  return Math.round(1024 * level ** 1.5); // power 1.5 curve (was level * 1024)
}

function calcLevelInfo(totalScore) {
  let level = 1;
  let cumulativeThreshold = 0;
  while (totalScore >= cumulativeThreshold + levelCost(level)) {
    cumulativeThreshold += levelCost(level);
    level++;
  }
  const xpIntoLevel = totalScore - cumulativeThreshold;
  const xpForNext = levelCost(level);
  
  return {
    level,
    xpIntoLevel,
    xpForNext,
    progress: xpIntoLevel / xpForNext // 0 to just under 1
  };
}

// ───────────── YOUR NAMES (invalid ones are skipped automatically) ─────────────
const USER_NAMES = `Tailgunner, David_S, Ceasar77, Master Chief, Tarzan, Khana, Heiphaistos, Esoteric_Joe, Nephilim4, ADHDTomas, Silversnoken, Illuminati, Neo, Skeletor, Joseph, Potter Harry, Abraham, Achilles, Cleopatra, Vader-saber, Genghis Khan, mini_matrix, Netrunner, Exfiller, Aphrodite, Hyperion, Einstein-3000, Baal, Tv-800, Annis, Zee, Lilly, Jonah, Philippa, Sara Daria, Camelo, tittyhunter14, wewerehere, Skywalker1, Hannibal, Venus_99, Snattarn, brainstorm2000, Typhoon_me, Carolus Claus, xxx_Zero_xxx, 007xena, Eyafjättlu1998, Mombasa, Blade, Anna, Zoe, Saharaisnow, Tony, Anastasia, zebramania, valhallkommer, VanDamme, Hauser, stickySteve, MrPoeAllan, Dr. Freeman, Alyx, missan, cleo, star69, Fight Club, Tyler Durden7, Max, GollumLives, the mummy, Heracles, Dracula, oMaley, mcLovin64, Xelda, Mimmi, PeterPan, Grabber1, bravo6, S7eve., Robert, Nova, Gandalf_Reaper, Anubis, Shinigami, Sun-Samurai, dosTo3vSky, CatwomanZ, zomBie, 10KBC, Elsa, Miza, Archimedes, Hypatia, Socrates5, DiogenesS, Ryu, Elvisp, Vegaman, slimeboy, BIGslim, IndyAnna37, CaptCobra, Capt_Fishy, Capt-Crysis, Stootzmon, Moony, Dr3lior, DrSpaz, DrEvil, KnowledgeWiz, Cruiser-1, EnigmaJoe, LuckyJack, _V_, LaraK, Jockeboi, Cybersinger, anUpd8, Bot-Sam, Bamboshi9, humanRobot, humanComputer, Sara Lambda, Uruk, Nic-98, 2K, Paemon, Blair Witch Z, B_the_Knight, Neon-King, The fat cat, Asmodius, Cato, skillyboy, aKiRa, Alex-not-great, Ryuk41, Slaggy, Georgia, Rosetta, Nicky_PG, Sticky Nicky, Julia78, ADD-Sam, Mr Morrhår, V, L, Ronin_Jack, H Hanzo, Dr. Slime, Dark-Messiah, RayZor, Razor-88, kINg, Penguin, Uruk-Hai, Fox, sSsankE, Snake, Silva, Arasaka, Drifter, oldSchool, lilD, Joker, Fakeru, Slider, Watari, 2BaGod49t, Antonio1, PemBok, Pat, Z, Aizawa, 2u3sDaY, Black Holer, emc2, PlayerNrOne, Obi One, Psycho, Zigma, Zeta R, Bruce_Sane, General45, Smith, Playa17, Solo, Sane, SaintNr1, corruptFile, Noregrets, Undertaker66, HopperZ, Lil-John, Reclaimer-17, Sam_Walker, Kito, Kira-0916, Knut, Khan, John Silver, Cpt Vain, Sonja, Original_sin, Esotericman, Vesuvius, Quintus, Macro, Abomination, Heretic1, TaRe9, dontH8, Dino, Black-Jesus, BlackMamba, LazerBoi, Mara, Emma27, Pekka600, gummies, Ra, Iris, Caesar, Odin88, BamboshiHunter, hope_less, Osiris, Isa, Mona, ToplessJoe, Bot_nr1, Xerxes, aBot99, K2, Turok, Luigi, ZeldaP, Ikaros, Einstein2.0, Bowser, Snorlax, Boboon64, Bobban, Pumpkin5, Ghost88, Sam, Rose, Mr. White, Smoke, Fox21, Jax, Nala, cAs3, Casper24, Mr Slim, JackJack, Uggla, 24se7en, 0mal8y, Siegfried, Chimera, Blade21, Åle, Rex, 321go, Mrs Fox, Cat77, bLade_run3r, Iamerror, Chris99, Ako, Pi, Hank1, B, bOb, Mario, Pikatchu2, Einstein_2.0, Obese-Ann, Shinobi, ApexJoe, Zig, Fanny, Lil-eric, Sai_tomi, Java, Rama, Santi1, Ober-Hara, Cpt-Carlsson, Drexler5, Motoko, Mats, Phil_17, Pena.SS, B.ill.biZ, Mr.inSane, Lara_Soft, SmiLLa_33, Koochee, LaMa-S, Kuro, Sara_95, Kami_san, bad.patch.1, 99.pure, hOly-sMokE, Animalbones, ICanFly, Jumanji69, Seventh-Son, Alex_88, mAx_tecH-3, Mini_Max, 6ee_M33, Er.hu, Man_2.0, imyrSensei, Bambi7, bOss_lE7el, Conan, KIM, monkey2man, Firstinspace, Nero, Dante_X, Q.2, 2B, laZer-titZ, Kol, officer_K, Cane, Mrs. Nasty, Ms Diva89, Ms. Dolores, nr.1oNe, bAd-Brea7H, cyb3r_Roy, Lee, Chun Lee, Lee-Pow, eLon_tuSk, El, 47 Ronin, Tokugawa-2000, Gunnar, Nr. One, Bad_Bot_1464, Siv.B, Lambda, OMEGA, McLovin, Laser-Balls, Zef-style, Mongo99, Ulla, Vinelo42, kUsE, Nils.04, Dan, O Yama, Aedelwulf, Ymir_J18, Ling-Ling, Popo, Boo, Kuno_72, David_W, Ghost, Skål, Skald, Pearl2.6, Jam, Enigma7ic, Q&A, SirLance1nGot, Jewel01, Sir Wallace, Iron Hayden, Turtle_07, gR1d, dRaKe, Alex_the_Ape, MobyD16k, Bad Batch, Frodo-24, bad_update, IamSam, Ozzy91, Las3r-Gandalf, Mo, Mumin, Pelle, Ali_81, Excalibur, Mr. Black, Mr. Red, Mr. Gold, Stan-66, k1NgAR70r, mama, Galileo, Newton_6.67, My-Phi-1.6, Cameo1, Borat-11, Vlad_10.0, Sithlord_K, Sith-512, Jake31, JohnOx, John Jr, 3v3, SalusaSescundus, Kaladan, Caliban, Muad Dib, Duncan, The Baron, Rautha, Alia, Atreides_J, Irulan04, Boba_Harkonnen, Mona Sax, Smooth, Lee Roy, Letho-41, 8.sara.8, 0.ana.0, API_me, Chuck Morris, I B M3, O-Malley, Duchess A, M-for-Morphine, Otto_AS, .50 Cal, Donald Trunk, Earl Grey 7, Sleeper, Lazy01, Supra-SX, Android-09, Demod51, 5avi5, Soma, Pentos, Odysseus, Pompey, HelenofTroy, Gaston1839, PlugMeIn, d33P_d1V3, aManual, Julius, Jonte, Johnna, Lövis, IsaBe11a-09, tHe1Go5, Oumahua, Kimi, Fred.049, Yolandi.02, 65 Gunner, Amaterasu, Fuji-san, Titan-81, Pål, Viking_30, M Demann, TjockTV, ADD Bob, Hayley_D, Max-R, Saka, Zeus, Apollo, Athena, Ares-8, Hades_12, Poseidon-OP, Demeter, Dionysus, Hephaestus, Eros, Pan22, Nemesis_01, Thanatos, Hypnos, Cronus, Rhea, Uranus, Gaia871, Nyx, Hemera, kKronoSs, c0Lossu5, Deckard-Runner, Stuckintoilet, Ridgeback, Scooter_Lax, Alpha-39, 3D63, Imastreom, Arvid, Dave_45, theDuke, single Shot, R_Mayer, Ric, Sick, Nic, Cat, Wloop, Waffles, Well-of-Souls, Soul 2.0, S3cond S0u1, Melan Blue eye, M_Typhoon, Team Human, The_Ancient, Ignis, Aard, Geralt83, Moz31, JKO, Replica, Shell69, Jonas, George_SR, Triforce, Weasley, Dumbledore, Belle, Dude-A, Angelico, Asterix, Arnold_F1, Cam, Xerox, Belsebub, Boba Fett, Lance5, WitchingHour, Owl-Witch, Ernesto, MVP, BFG, Tim, Rolf Rally, Tony M, Loop 75, Cider, Relax2, Half-Life-S, s1PP1n, Blip, Blink83, Zeppelin, Brad Bentle, desivista, P. Jenkins, Haddon, Hadron_C, h0ly-m0ly, Darth Mall, DevilishEM, apwe, Biohazard2, Oil_A, Volk, BadPassenger, Cruz, Alvarez, Li Huel, Shiek, Duncan A, Agamemnon, Qwerty, Sierra-NV, Lucass, Luke_BC, pAr7icle, Ambigrama, Forsell, _Nebula_, _AAA_, _I_, Singularity, C note, PainMax, Core, CPU, GPU, Nobreak, Oats, Scuba, Scooby, Flintstone, Die Hard Z, Liva, Ohm, NoW0rries, Avantgarde, Booba, 3lfen Lied, Newt, Xeno M, 300VIPs, Spartan 1, bAd_ki22er, Face-Hugger, Bad_Present, IamGift, VipersA, winteriscoming, the Oak, Pontif, Joman, Jamal, Ala ad-Din, Sticky Nic, D_Jevskij, Deezer, Mouse, Trinity, Morpheus, Tyler Durden, Dozer, Cypher, Virus01, FlashMe1, Mr. Anderson, Mr. Fox, P51-M, Zero, 0dessa, WeGotFusion, Coldfusion, Mezcal, Dwarrodelf, Balin-124, Evey, Darius, Hannibal_Y13, SPOR, aZerg, T1tus, rA6ar, Emperor-T, God3mperor, Furiosa, MillerX, Xenon, Full-Blood, Citizen_X, M_key, Kynes, Walpietro, Wallander, Emperor, Empire, Rolexcane, Siv_A, g0d 3mperor, mamaOsis, Dan Brown, Steven Ping, moonDanc3r, Torpedo, nophonesatgym, Ranma, Bamboo_SA, Noodle12, Jessica D, Samurai, Zigma_PG, Vega, Sumo, Playstation 9, Nintendo 46, Big-Slim, Andor5, Andromeda, Lisa, Orion, -WarStars-, Sirius, Obi-Two, Kenobi, Anakin_02, 3NUD, n0Scope, Kami, Shelley, Shelby, IonsSam, RavenC, Viktor, Selene B, ser7er, Server07, H0tPapa, hoto_fil, Perumov, Ivan, Nance, NanA, Rico, Rogue 1, Djinn, Efreet, Shepherd, Tigris of Gaul, Spirit of Ra, Lematon SS, Feuerwehrmann, HMS Smart, HMS Nova, Infinity-OP, Tamesis, Argone, Demos, Diogenes, ElDorad0, Sailor, Cerebus, Hydra_3.1, Pluto, Bad-Planet, God Comet, Sickan256, 1080-IO, Ares, M3t30r, Player Nr 1, FromAbove, Sputnik, Ragnar, Ragnarök, Satellite17, Animorph, SailorSam, Vilkis, Ramis, Ball, Prime, Optimus08, Saw, Brainiac, Cee, Vie, XYZ, Zlatan, Messi, Plato, Socrates, IndianDecree, Zack Sparrow, Vilgot, Hans M, the3y3, Ubakk, Obek, lw1nn, Creed, Owl, Redwine, C0n7ro11, Dust, IamSamtoo, Die Hardman, dUmmKopf, Boomer01, Tweaker_Max, Particle, Patient Zero, StoneofJordan, Death Star, Nux, Nix, Styx, Tim_Hugger, -N00S-, Nos, DeanAtor, Lion King, Tiger JSR, No-limit, Åsa, Estelle, Filip, Mark, Mac, MaxSack, Macknowit, McFree, Conor, Sara 71, Twin Owl, Leeman, Lok, Walker-993, SexBox, Sub Zero, Waterboy, Fat-Snake, Fat_Ballerina, Scatman, Afro33k, RedDemon, Blue-Demon, InoGeisha, D-note, Elvispelvis, Elvis, Hitomi, Juno, Janus_FA, Jack09, Gandalf White, whatn0t, urb3stn9t, a_M8, Soldmysoul, Black_Star, Whatno7, SAY10, wildflower, Sunshine, theMatri8, theMist, Misty 09, Adiago, Adagio, Dio, Good_1, Overl0rd, General Cobra, Dr. Spion, Dr. Dirt, Underdweller, avA1on, The_Thing, Tellus-Spawn, Spawn, Venom_04, MM, MarilynHanson, WhitePanter, Dr Snuggles, Loo Fish, Shadowbanana, Stress-hero, Bad_Shrink, Naughty_Rabbit, Iron Clad, Escapedconvict, President, Senator_Brutus, JoelWing, dntgotRavnholm, Peach, Sliver21, Slytherin, Opal4551, M Bakalova, Chernobyl_RE, Stalker, Radioactor, 88jumper, Jackie Chan, CTHDragon, Shogun, Daimyo06, Shogun Style, Gollum-S, IknowNothing_S, Diamond, Hooligan_SS, NoMoney, NewMoney, Titanic_2.0, Cyclop-74, George Orwell, Nineteen84, 19-eighty-four, Gangroo, genshima118, Kunoville, Deville, Medusa, Ursula, Ariel03, Zed Stark, Johnny S, HereisJohnny, Allworknoplay, Lookatme99, Edvard_C, JFK, B. Almighty, Ozymandias, The Poet, Bad Nurse 01, iamhappy, drinktoomuch, Iamtoomuch, Kong, King Kong, King of Kings, Iamnothumble, Breaking Bad, Ramesses II, P. B. Shelley, Poe, E A Poe, Miss Underhill, Ms Dolores, Dankojones1, HMS Sloppy, HMS Victory, HMS Sieve, Herr Ober, Interstellar 2, Finex-zx, Wormhole, Bug, Noose, Moose, 3tits, Blade Runner, Yamato, Musashi, Cubiclightyear, Columbus, Neo Neo, Onlyme, The Saviour, Letho II, MLKing, Helen_of_Soy, Greece_won, The Sauce, Chilicrotch, Thor, Loki, Odin the Dane, Danelag, Saxon, Norman, William C, Hattori Hanzō, Omegamomo, A the G, Kal-El, Clark Kent 2K, Prince Oberon, Prince Daemon, Son-Goku, Vegeta, Freezer, Queen Gorgo, Pleistarchos, Pausanias, Leonidas, Vector, DyeBeard, Sneaky C, Princess Leia, Radar, Sonar43, Bauhauser, Submars-008, Nostromo, Nostrovia, Kanpai, illiterate_AD, MswereOK800YA, 10K_BC, Gustav Vasa, A glitch, GlitchInMatrix, GTA 6, GTA, GTA 7, FourthHorsemen, Church 666, Geronimo, Revenant, Diablo OS, Foresythe, SS_Cell, Cells, DNA, Slater-Robin, TheCooler, Red Robin, Escape, 3scapism, Eso 7eric, Unreal1, incorp0real, Joxan, TN_Stuff, AudreyUX, SwordfishAtp, Odd Gamer 2, TN_Tony, Saga, BinaryB0b, S0S, Catlover9lives, 9 Lives, Twosouls, L0stSoul191, Scipio AAnus, Nathan Drake, Indiana Jones, BarbarianHorde, Herodotus, LeoNapalm, TeoTumör, Moe_JJ, E.T. phoneMe, Pompeii_RIP5, E.T. iPhone, Iamnotbald, IamNotaN3rd1.0, n0t a H3r0, I_caan_spel_u, mini-Mars, LifeonMars, Venusucks, Peter Pie, Iron-tits69, Ms.HeavyMetal, n0trasist, I can sing, Keepemout, Letmeg0, oboyman, Godfe11a, John Wixck, Rollo, Caspercango, Lalla_mkey, Toulouse, Vecna, Vhagar, Seasmoke, Caraxes, Gandalf the Pink, James_Blond_012, SMillan, Stormtrooper, Johnnyballs, ImmortanJoe, Mothership, Mother, Hindenburg, Forbidden-face, Mask_on_forP, Fac3hugger, Patient Zer0, AFKgamer, Low0xygen, Morphineus, Gammaray, Good_radiation, Jiggsaw, Sawer, The Keymaker, Little Maker, theKeyMak3r, Keymaker, The Architect, Thearchit3ct, Venom Spawn, Hercules Ol, Longlong, Linlin, Kong Li, Weiwei, Elrond_3K1, Sheltie_lover, HuskieLover, Stampede_Dowa, Myanmaar, La_Warga, Kirk_Franklin, Jim Kirkwood, KIRA, Casey Baffle, small caps, Long_john, The_Witcher, The_Witcher_301, 31r0n9, 3lr0nd_Skywa1ker, Subayaa, Kirk Blackwood, Beatme, ShakespearOlle, Hortung, Bragi, Elfar, Freyjudóttir, MaltFiction, ftoenju, kingpenguin28, Balazs, oliver2154, John Congdon, Luna, SJMrivera, LOLGersco, Möllerström, izzy420, LEO BODÉN, Nichole653, Filtr EU, Maia_Papaia, Linus, Madeleinebratt, Taiska, Lieu Tang, Scorpi0n, Raiden, Johnny Cage, Kung Lao, Noob Saibot, Shang Tsung, Sonya Blade, Shao Kahn, Reptile, Baraka, Mileena, Jax88, Kintaro_86, Speedomatic, Ali G, Booyakasha, Dr. Manhattan, Ape of God, Black Rainbow, re8elwaistdown, DisposableTeen, Caput Draconis, Mrs. Norris, Tinybluewhale, swimandswallow, Ravenholm, Raven_W, N0nSense1, RedQueen`

  .split(",").map((s) => s.trim()).filter(Boolean)
  .filter((name) => validateUsernameServer(name).length === 0);

// building blocks for the generated names
const WORDS_A = ["Shadow", "Night", "Iron", "Frost", "Pixel", "Rogue", "Storm", "Lucky", "Cyber", "Neon",
  "Turbo", "Ninja", "Viking", "Raven", "Ember", "Crimson", "Silent", "Atomic", "Mystic", "Rusty",
  "Sneaky", "Cosmic", "Toxic", "Wild", "Golden", "Dark", "Swift", "Brainy", "Quiz", "Trivia", "Mega", "Lazy", "Ub", "George", "Sam", "Delta", "Maw", "Ion", "Man", "Wiz", "Visage", "Lord", "Byron", "Tolkien", "Herbert", "Frank", "Garin", "Stoli", "Slivovitz", "Whiskey", "Bourbon", "Be33r", "Cat", "Gin", "Ling", "Brandy", "bR0Ady", "mAnn", "Cola", "Sake", "Rum", "Ron", "Gina", "Carl", "Moxy" ];
const WORDS_B = ["Wolf", "Hunter", "Wizard", "Knight", "Slayer", "Mage", "Fox", "Ghost", "Rider", "Smith",
  "Baker", "Gamer", "Boi", "Queen", "King", "Owl", "Falcon", "Bear", "Pilot", "Nerd", "Guru", "Master",
  "Ranger", "Viper", "Tiger", "Dragon", "Pirate", "Monk", "Sage", "Brain", "Panda", "Ace", "M", "B", "W", "AA", "BB", "Q", "LP", "Sammy", "Fighter", "Pit", "J", "Manuel", "Smart", "Gold", "4K", "8KK", "PP", "Kilo", "s0ul", "Sun", "31", "AR", "01", "51", "21", "ZzZ", "w17hiN", "Messiah", "Atme", "M33", "M30", "81", "88", "91", "97", "99", "ID", "DD", "AI", "IA", "Runner" ];

// ───────────── seeded random (same SEED = same bots) ─────────────
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const rint = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const isBotUid = (uid) => typeof uid === "string" && uid.startsWith(BOT_PREFIX);
const fmt = (n) => n.toLocaleString("en-US");
const args = new Set(process.argv.slice(2));

// ───────────── names ─────────────
function genName() {
  const a = pick(WORDS_A), b = pick(WORDS_B);
  const n = pick([1, 2, 2, 4]); // one, two or four digits
  const d = n === 1 ? String(rint(1, 9)) : n === 2 ? String(rint(10, 99)) : String(rint(1961, 2012));
  const sep = pick(["", "-", "_"]);
  const name = pick([
    () => a + b, () => a + "_" + b, () => a + "-" + b, () => a + " " + b,
    () => a + b + d, () => a + sep + d, () => b + sep + d, () => a + b.toLowerCase(),
  ])();
  return rand() < 0.15 ? name.toLowerCase() : name;
}

function buildNames(takenByRealUsers) {
  const seen = new Set([...takenByRealUsers].map((name) => name.normalize("NFC").toLowerCase()));
  const names = [], skipped = [];
  for (const originalName of USER_NAMES) {
    const n = originalName.normalize("NFC");
    const key = n.toLowerCase();
    if (validateUsernameServer(n).length || seen.has(key)) { skipped.push(originalName); continue; }
    seen.add(key); names.push(n);
  }
  for (let guard = 0; names.length < POOL_SIZE && guard < 50000; guard++) {
    const n = genName(), key = n.toLowerCase();
    if (seen.has(key) || validateUsernameServer(n).length) continue;
    seen.add(key); names.push(n);
  }
  return { names, skipped };
}

async function loadAvatars() {
  const file = path.join(__dirname, "avatars.txt");

  // node seed-bots.js --avatars-from https://quizgamer.se/<page with the avatar picker>
  // reads the page's HTML, takes every <img class="profile-pic-option">, saves them to avatars.txt
  const i = process.argv.indexOf("--avatars-from");
  if (i > -1) {
    const pageUrl = process.argv[i + 1];
    if (!pageUrl || pageUrl.startsWith("--")) die("--avatars-from needs a page URL after it.");
    const res = await fetch(pageUrl);
    if (!res.ok) die(`Could not fetch ${pageUrl} (HTTP ${res.status}).`);
    const html = await res.text();
    const found = (html.match(/<img\b[^>]*>/gi) || [])
      .filter((tag) => tag.includes("profile-pic-option"))
      .map((tag) => (tag.match(/\bsrc="([^"]+)"/i) || [])[1])
      .filter((u) => u && PIC_REGEX.test(u));
    const fetched = [...new Set(found)];
    if (!fetched.length) die("No profile-pic-option images with a valid .webp URL in that page's HTML. Is it the page that contains the avatar picker? Otherwise paste the URLs into avatars.txt by hand.");
    fs.writeFileSync(file, fetched.join("\n"));
    console.log(`Saved ${fetched.length} avatar URLs to avatars.txt`);
  }

  if (!fs.existsSync(file)) die("avatars.txt not found next to seed-bots.js. Use --avatars-from <page url>, or paste one URL per line.");
  const urls = [...new Set(fs.readFileSync(file, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
  const bad = urls.filter((u) => !PIC_REGEX.test(u));
  if (bad.length) die("These avatar URLs would be rejected by completeProfile's PIC_REGEX:\n  " + bad.join("\n  "));
  if (!urls.length) die("avatars.txt is empty.");
  return urls;
}

function die(msg) { console.error("\n✖ " + msg + "\n"); process.exit(1); }

// ───────────── bots ─────────────
function makeTopicCounts(fav, total) {
  // fav topic must be the one with the most games (that is how fav topic is defined)
  const games = Math.max(4, Math.round(total / rint(250, 600)));
  const favShare = Math.max(2, Math.round(games * (0.4 + rand() * 0.3)));
  const counts = { [fav]: favShare };
  let left = games - favShare;
  for (const t of shuffle(TOPICS.filter((x) => x !== fav)).slice(0, rint(1, 3))) {
    const n = Math.min(left, rint(1, Math.max(1, favShare - 1)));
    if (n > 0) { counts[t] = n; left -= n; }
  }
  counts[fav] += left;
  return counts;
}

const usernameKey = (name) => name.normalize("NFKC").toLowerCase();

function makeBots(names, avatars) {
  const [lo, hi] = TOTAL_RANGE;
  // log-uniform: lots of small players, a few whales (like a real leaderboard)
  const totals = names.map(() => Math.round(lo * Math.pow(hi / lo, rand()))).sort((a, b) => b - a);
  totals[0] = hi; totals[totals.length - 1] = lo;
  const order = shuffle(names.map((_, i) => i)); // which bot gets which total
  return names.map((username, i) => {
    const total = totals[order[i]];
    const info = calcLevelInfo(total);
    const favTopic = rand() < MATH_FAV_TOPIC_CHANCE ? "math" : pick(NON_MATH_TOPICS);
    return {
      uid: BOT_PREFIX + String(i + 1).padStart(3, "0"),
      username,
      usernameLower: usernameKey(username),   // use your variable name for the bot's name
      profilePicUrl: pick(avatars),
      favTopic,
      totalScore: total,
      level: info.level,
      levelProgress: info.progress,
      skill: 1 - order[i] / (names.length - 1), // 1 = best bot, 0 = weakest
      topicCounts: makeTopicCounts(favTopic, total),
    };
  });
}


const toEntry = (b, score) => ({
  uid: b.uid, username: b.username, profilePicUrl: b.profilePicUrl,
  favTopic: b.favTopic, level: b.level, score,
});

function compareBoardEntries(a, b, useTime = true) {
  if (a.score !== b.score) return b.score - a.score;
  if (useTime) {
    const aTime = Number.isFinite(a.timeSecs) ? a.timeSecs : Infinity;
    const bTime = Number.isFinite(b.timeSecs) ? b.timeSecs : Infinity;
    if (aTime !== bTime) return aTime - bTime;
    const aUid = String(a.uid || "");
    const bUid = String(b.uid || "");
    return aUid < bUid ? -1 : aUid > bUid ? 1 : 0;
  }
  return 0;
}

function weightedOrder(candidates, topic, favoriteMultiplier) {
  return candidates.map((candidate) => ({
    ...candidate,
    selectionKey: -Math.log(Math.max(rand(), Number.EPSILON)) /
      (Math.max(candidate.raw, Number.EPSILON) * (candidate.bot.favTopic === topic ? favoriteMultiplier : 1)),
  })).sort((a, b) => a.selectionKey - b.selectionKey);
}

// Build a visible top-100 list and a full simulated rank list for a topic + tier.
function buildBoard(bots, topic, tier, unlimited) {
  // Only bots meeting the tier's required level can appear on that board (season games: everyone).
  const need = SEASON_TOPICS.includes(topic) ? 1 : TIER_REQUIREMENTS[tier];
  const eligible = bots.filter((b) => b.level >= need);
  const candidates = eligible.map((bot) => ({
    bot,
    raw: Math.min(1, bot.skill * 0.65 + rand() * 0.35) ** 2.2,
  }));
  const topCount = Math.min(10, candidates.length);
  const top = weightedOrder(candidates, topic, 5).slice(0, topCount);
  const topBots = new Set(top.map((candidate) => candidate.bot));
  const remaining = candidates.filter((candidate) => !topBots.has(candidate.bot));
  const tailOrder = weightedOrder(remaining, topic, 3);
  const tail = tailOrder.slice(0, TOP_N - top.length);
  const beyondTop = tailOrder.slice(TOP_N - top.length);
  const chosen = [...top, ...tail];

  // Map the existing skill-driven score curve onto the topic-weighted rank order.
  const raw = chosen.map((candidate) => candidate.raw).sort((a, b) => b - a);
  const mn = Math.min(...raw), mx = Math.max(...raw);
  const [lo, hi] = HIGHSCORE_RANGE;
  const topLo = lo + 1; // Keep every lower-ranked bot below the visible top-100 range.
  // Use one jitter per unlimited board so score scaling preserves the selected rank order.
  const unlimitedScale = unlimited ? UNLIM_FACTOR * (0.92 + rand() * 0.16) : 1;
  const entries = chosen.map(({ bot }, i) => {
    let s = topLo + (hi - topLo) * ((raw[i] - mn) / (mx - mn || 1));
    s *= unlimitedScale;
    return {
      ...toEntry(bot, Math.ceil(s * TIER_MULTIPLIERS[tier])),
      timeSecs: 20 + Math.round((1 - bot.skill) * 120),
    };
  });
  const tailScoreLevels = Math.min(
    Math.floor(lo - HIGHSCORE_BOTTOM) + 1,
    Math.max(2, Math.ceil(beyondTop.length / 10))
  );
  const lowerEntries = beyondTop.map(({ bot }, i) => {
    const level = beyondTop.length === 1
      ? tailScoreLevels - 1
      : Math.round(i * (tailScoreLevels - 1) / (beyondTop.length - 1));
    const rankFraction = level / (tailScoreLevels - 1);
    const baseScore = lo - (lo - HIGHSCORE_BOTTOM) * rankFraction;
    return {
      ...toEntry(bot, Math.ceil(baseScore * unlimitedScale * TIER_MULTIPLIERS[tier])),
      timeSecs: 20 + Math.round((1 - bot.skill) * 120),
    };
  });
  return {
    entries,
    allEntries: [...entries, ...lowerEntries].sort((a, b) => compareBoardEntries(a, b)),
    eligibleCount: eligible.length,
  };
}

// Humans and bots compete for the same top-N slots.
function mergeBoard(existingEntries, botEntries, useTime = true) {
  const real = (existingEntries || []).filter((e) => !isBotUid(e.uid));
  const entries = new Map();
  for (const entry of [...real, ...botEntries]) {
    if (!entry || typeof entry.uid !== "string") continue;
    const existing = entries.get(entry.uid);
    entries.set(entry.uid, existing ? { ...existing, ...entry } : entry);
  }
  return [...entries.values()]
    .sort((a, b) => compareBoardEntries(a, b, useTime))
    .slice(0, TOP_N);
}

// ───────────── firestore ─────────────
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});
const db = admin.firestore();

function newWriter() {
  const w = db.bulkWriter();
  w.onWriteError((err) => { console.error("  write failed:", err.documentRef.path, err.message); return false; });
  return w;
}

function confirm(q) {
  if (args.has("--yes")) return Promise.resolve(true);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q + " (y/N) ", (a) => { rl.close(); res(/^y/i.test(a)); }));
}

const line = (id, e) =>
  e.length
    ? `  ${id.padEnd(24)} ${String(e.length).padStart(3)} rows   ${fmt(e[0].score)} … ${fmt(e[e.length - 1].score)}   (Lvl ${e[0].level} … ${e[e.length - 1].level})`
    : `  ${id.padEnd(24)}   0 rows   (no eligible bots or real entries)`;

async function seed(dry) {
  const avatars = await loadAvatars();

  // existing users: find old bots, and the names real players already own
  const usersSnap = await db.collection("users").select("username").get();
  const takenNames = new Set(), oldBotIds = [];
  usersSnap.forEach((d) => {
    if (isBotUid(d.id)) oldBotIds.push(d.id);
    else takenNames.add(String(d.get("username") || "").toLowerCase());
  });

  const { names, skipped } = buildNames(takenNames);
  const bots = makeBots(names, avatars);
  console.log(`\n${bots.length} bots (${USER_NAMES.length - skipped.length} from your list, ${bots.length - (USER_NAMES.length - skipped.length)} generated), ${avatars.length} avatars`);
  if (skipped.length) console.log("Skipped from your list (invalid / too long / duplicate / already in the users collection): " + skipped.join(", "));

  const lbSnap = await db.collection("lbTop").get();
  const existing = {};
  lbSnap.forEach((d) => { existing[d.id] = d.data().entries || []; });

  // build every list
  const boards = {};
  const botRankings = {};
  const warnings = [];
  const totalBots = bots.slice().sort((a, b) => b.totalScore - a.totalScore).slice(0, TOP_N).map((b) => toEntry(b, b.totalScore));
  boards.total = mergeBoard(existing.total, totalBots, false);
  const rankOf = new Map(boards.total.map((e, i) => [e.uid, i + 1]));
  const gamesToSeed = [
    ...TOPICS.map((topic) => [topic, TIERS]),
    ...SEASON_TOPICS.map((topic) => [topic, [SEASON_TIER]]),
  ];
  for (const [topic, tiers] of gamesToSeed) {
    for (const tier of tiers) {
      for (const kind of ["score", "unlim"]) {
        const id = `${kind}-${topic}-l${tier}`;
        const b = buildBoard(bots, topic, tier, kind === "unlim");
        if (b.eligibleCount < TOP_N) {
          warnings.push(`${id}: ${b.eligibleCount} eligible bots; under-level bots skipped, so the bot portion will have fewer than ${TOP_N} entries.`);
        }
        boards[id] = mergeBoard(existing[id], b.allEntries);
        botRankings[id] = b.allEntries.map(({ uid, score, timeSecs }) => ({ uid, score, timeSecs }));
      }
    }
  }

  console.log(`\n${Object.keys(boards).length} lists. A few of them:`);
  for (const id of ["total", "score-science-l1", "score-science-l4", "unlim-science-l1", "unlim-science-l4", "score-winter-l3", "unlim-winter-l3"]) console.log(line(id, boards[id]));
  if (warnings.length) console.log("\nWarnings:\n  " + warnings.join("\n  "));

  const staleBots = oldBotIds.filter((id) => !bots.some((b) => b.uid === id));
  console.log(`\nWill write ${bots.length} user docs, ${Object.keys(boards).length} lbTop docs, ${Object.keys(botRankings).length} full bot-rank docs, ${TOPICS.length * TIERS.length + SEASON_TOPICS.length} leaderboards docs` +
    (staleBots.length ? `, and delete ${staleBots.length} old bot users that are no longer in the pool` : "") + ".");
  if (dry) return console.log("Dry run – nothing was written.");
  if (!(await confirm("Write this to the database now?"))) return console.log("Cancelled.");

  const w = newWriter();
  const now = new Date();
  for (const b of bots) {
    w.set(db.collection("users").doc(b.uid), {
      username: b.username, usernameLower: b.usernameLower, profilePicUrl: b.profilePicUrl, favTopic: b.favTopic,
      level: b.level, levelProgress: b.levelProgress, totalScore: b.totalScore,
      topicCounts: b.topicCounts, rank: rankOf.get(b.uid) || 0,
      hasChangedUsername: true, isBot: true, updatedAt: now,
    });
  }
  for (const id of staleBots) w.delete(db.collection("users").doc(id));
  for (const [id, entries] of Object.entries(boards)) {
    w.set(db.collection("lbTop").doc(id), { entries, updatedAt: now });
    if (id.startsWith("score-") && entries.length) {
      w.set(db.collection("leaderboards").doc(id.slice("score-".length)),
        { topScore: entries[0].score, topUsername: entries[0].username, updatedAt: now }, { merge: true });
    } else if (id.startsWith("score-")) {
      w.delete(db.collection("leaderboards").doc(id.slice("score-".length)));
    }
  }
  for (const [id, entries] of Object.entries(botRankings)) {
    w.set(db.collection("lbBotRanks").doc(id), { entries, updatedAt: now });
  }
  await w.close();
  await db.collection("meta").doc("ranksDirty").set({ dirty: true }, { merge: true });
  console.log("Done.");
}

async function removeBots(dry) {
  const usersSnap = await db.collection("users").select().get(); // ids only
  const botIds = usersSnap.docs.map((d) => d.id).filter(isBotUid);
  const lbSnap = await db.collection("lbTop").get();
  const botRanksSnap = await db.collection("lbBotRanks").get();

  // plan first, write after the confirmation (BulkWriter starts sending as soon as ops are queued)
  const now = new Date();
  const ops = [];
  let emptied = 0;
  for (const d of lbSnap.docs) {
    const entries = d.data().entries || [];
    const kept = entries.filter((e) => !isBotUid(e.uid));
    if (kept.length === entries.length) continue;
    const gameId = d.id.startsWith("score-") ? d.id.slice("score-".length) : null;
    if (kept.length === 0) {
      emptied++;
      ops.push((w) => { w.delete(d.ref); if (gameId) w.delete(db.collection("leaderboards").doc(gameId)); });
    } else {
      ops.push((w) => {
        w.set(d.ref, { entries: kept, updatedAt: now });
        if (gameId) w.set(db.collection("leaderboards").doc(gameId),
          { topScore: kept[0].score, topUsername: kept[0].username, updatedAt: now }, { merge: true });
      });
    }
  }
  console.log(`\nRemoving ${botIds.length} bot users; cleaning ${ops.length} lbTop lists (${emptied} of them end up empty and are deleted, with their leaderboards doc), and deleting ${botRanksSnap.size} full bot-rank docs.`);
  if (dry) return console.log("Dry run – nothing was removed.");
  if (!(await confirm("Remove all bots now?"))) return console.log("Cancelled.");

  const w = newWriter();
  ops.forEach((op) => op(w));
  for (const id of botIds) w.delete(db.collection("users").doc(id));
  for (const doc of botRanksSnap.docs) w.delete(doc.ref);
  await w.close();
  await db.collection("meta").doc("ranksDirty").set({ dirty: true }, { merge: true });
  console.log("Done.");
}

(async () => {
  console.log("Project:", admin.app().options.projectId || process.env.GOOGLE_CLOUD_PROJECT || "(taken from your credentials)");
  if (process.env.FIRESTORE_EMULATOR_HOST) console.log("Using emulator:", process.env.FIRESTORE_EMULATOR_HOST);
  const dry = args.has("--dry-run");
  if (args.has("--remove")) await removeBots(dry); else await seed(dry);
})().catch((e) => { console.error(e); process.exit(1); });