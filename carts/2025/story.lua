local rom<const> = require('bmsx/assets')
local schoolplein<const> = { 'Op het schoolplein spreek je met je vriendin.', 'Ze lijkt bezorgd.' }
local wekker<const> = { 'De wekker gaat af.', 'Maya wordt semi-wakker.' }
local rotwekker<const> = { '"Die rotwekker ook!" denkt ze bij zichzelf.' }
local verleiding<const> = { '"Kan Maya weerstand bieden aan de verleiding?"' }

return {
	title = {
		kind = 'title',
		bg = rom.image_titel_addr,
		options = {
			{ label = 'Classic', edition = 'classic' },
			{ label = 'Extended', edition = 'extended' },
		},
		next = 'intro',
	},

	intro = {
		kind = 'fade',
		next = 'overgang_monday',
	},

	-- =====================
	-- MONDAY
	-- =====================
	overgang_monday = {
		kind = 'transition',
		day = 1, period = 'MORNING',
		label = 'MONDAY',
		next = 'klas',
	},

	klas = {
		kind = 'dialogue',
		bg = rom.image_klas1_addr,
		typed = true,
		pages = {
			{ 'Het is een dag zoals andere dagen.', 'Gehaast en gestrest naar school.' },
			{ 'En na al die verveling op school,', 'ook nog een bak huiswerk mee naar huis.' },
		},
		next = 'overgang_monday_middag',
	},

	overgang_monday_middag = {
		kind = 'transition',
		day = 1, period = 'AFTERNOON',
		label = 'MONDAY AFTERNOON',
		next = 'schoolplein',
	},

	schoolplein = {
		kind = 'dialogue',
		bg = rom.image_vriendin_addr,
		typed = true,
		pages = {
			schoolplein,
			{ speaker = 'vriendin', 'Woensdag is er een belangrijke toets.', 'Je moet goed voorbereid zijn.' },
		},
		extended_pages = {
			schoolplein,
			{ speaker = 'vriendin', 'Donderdag is er een belangrijke toets.', 'Je moet goed voorbereid zijn.' },
		},
		next = 'vriendin_choice',
	},

	vriendin_choice = {
		kind = 'choice',
		bg = rom.image_vriendin_addr,
		prompt = { 'Wat zeg je?' },
		options = {
			{
				label = '\"Ik ga vanavond eerst Persona 4 spelen.\"',
				effects = { { stat = 'rust', add = 1 }, { stat = 'planning', add = -1 } },
				result_pages = {
					{ 'Je vriendin zucht.', 'Ze kent je langer dan vandaag.' },
					{ 'Planning -1', 'Rust +1' },
				},
				next = 'overgang_monday_evening',
			},
			{
				label = '\"Ik ben echt gestrest.\"',
				effects = { { stat = 'rust', add = 1 } },
				result_pages = {
					{ 'Je vriendin stelt je gerust.', 'Rust +1' },
				},
				next = 'overgang_monday_evening',
			},
		},
	},

	overgang_monday_evening = {
		kind = 'transition',
		day = 1, period = 'EVENING',
		label = 'MONDAY EVENING',
		next = 'monday_evening',
	},

	monday_evening = {
		kind = 'dialogue',
		bg = rom.image_kamer_avond_addr,
		typed = true,
		pages = {
			{ 'Op haar bureau liggen haar boeken.', 'Daarnaast ligt de controller.' },
		},
		next = 'overgang_monday_gamen',
		extended_next = 'monday_evening_choice',
	},

	monday_evening_choice = {
		kind = 'choice',
		bg = rom.image_kamer_avond_addr,
		prompt = { speaker = 'maya', '"Wat zal ik eens openslaan?"' },
		options = {
			{
				label = 'Mijn boek. Bladzijde 42.',
				effects = { { stat = 'planning', add = 1 } },
				result_pages = {
					{ 'Maya vist een roze papiertje uit haar tas.', 'Planning +1' },
				},
				next = 'overgang_monday_study',
			},
			{
				label = 'Persona 4. Mijn save van gisteren.',
				effects = { { stat = 'rust', add = 1 } },
				result_pages = {
					{ 'De controller wint op armlengte.', 'Rust +1' },
				},
				next = 'overgang_monday_gamen',
			},
		},
	},

	overgang_monday_study = {
		kind = 'fade',
		next = 'monday_study',
	},

	monday_study = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'Na een halfuur heeft Maya nog precies één vraag.' },
			{ speaker = 'maya', '"Hoe komen ze in vredesnaam aan die zeven?"' },
			{ 'Ze schrijft het op en plakt het briefje bij de som.' },
			{ speaker = 'maya', '"Zo. Morgen mag de juf eens iets oplossen."' },
		},
		next = 'overgang_monday_night',
	},

	overgang_monday_gamen = {
		kind = 'fade',
		next = 'monday_gamen',
	},

	monday_gamen = {
		kind = 'dialogue',
		bg = rom.image_gamen_addr,
		typed = true,
		pages = {
			{ 'Maya besluit thuis lekker Persona 4 te spelen.' },
			{ 'Het is toch ook een vorm van sociale vorming!' },
			{ 'En huiswerk is toch stom.' },
			{ 'Awel, het wordt toch tijd om te gaan slapen.' },
		},
		next = 'overgang_monday_night',
	},

	overgang_monday_night = {
		kind = 'transition',
		day = 1, period = 'NIGHT',
		label = 'MONDAY NIGHT',
		next = 'monday_night',
	},

	monday_night = {
		kind = 'dialogue',
		bg = rom.image_slaap_n_addr,
		typed = true,
		pages = {
			{ 'Maya ligt \'s avonds lekker te ronken.', },
			{ 'De problemen van morgen zijn', 'voor de Maya van morgen.' },
			{ 'Die laten we voor morgen.' },
			{ 'Maar...', 'Dan wordt ze "wakker" in een droom...' },
		},
		next = 'to_igor',
	},
	to_igor = {
		kind = 'fade',
		next = 'igor',
	},

	igor = {
		kind = 'dialogue',
		bg = rom.image_igor_addr,
		typed = true,
		pages = {
			{ 'Een mysterieuze figuur verschijnt.', 'Hij noemt zichzelf Sintigor.' },
			{ speaker = 'sintigor', '"Welkom, Maya.', 'Ik zie dat je van goede spellen houdt."' },
			{ speaker = 'sintigor', '"Maar je zal moeten beseffen dat', 'je keuzes gevolgen hebben."' },
			{ speaker = 'maya', '"Wat bedoel je?"' },
		},
		next = 'igor_choice',
	},

	igor_choice = {
		kind = 'choice',
		bg = rom.image_igor_addr,
		prompt = { speaker = 'sintigor', '"Je zult het snel genoeg ontdekken."',},
		options = {
			{
				label = 'Uh ja, whatever.',
				effects = { { stat = 'opdekin', add = 1 } },
				result_pages = {
					{ 'Sintigor lacht.', 'Hij weet wat jou te wachten staat.', 'Opdekin +1' },
				},
				next = 'overgang_tuesday_morning',
			},
			{
				label = 'Nogal verontrustend dat Sinterklaas in de dromen van kinderen verschijnt.',
				effects = { { stat = 'makeup', add = 1 } },
				result_pages = {
					{ speaker = 'sintigor', '"Ik ben Sintigor, niet Sinterklaas.' },
					{ 'Jouw opmerking is wel scherp en laat je er beter uitzien."', 'Make-up +1' },
				},
				next = 'overgang_tuesday_morning',
			},
		},
	},

	-- =====================
	-- TUESDAY – WEKKER
	-- =====================
	overgang_tuesday_morning = {
		kind = 'transition',
		day = 2, period = 'MORNING',
		label = 'TUESDAY MORNING',
		next = 'ochtendpijn',
	},

	ochtendpijn = {
		kind = 'dialogue',
		bg = rom.image_ochtendpijn_addr,
		typed = true,
		pages = {
			wekker, rotwekker,
			{ '"Gelukkig hebben ze daarom snooze uitgevonden."', 'Maar is dat wel verstandig met een toets op komst?' },
			verleiding,
		},
		next = 'combat_wekker',
	},

	combat_wekker = {
		kind = 'combat',
		monster_imgid = rom.image_monster_snoozer_addr,
		rounds = {
			{
				prompt = { 'De wekker gaat af.', 'Tijd voor een snooze?' },
				options = {
					{ label = '\"Nog eventjes dan.\"', outcome = 'dodge', points = 0 },
					{ label = '\"Neen! Ik ga opstaan!\"', outcome = 'hit', points = 1 },
				},
			},
			{
				prompt = { 'De oogjes worden zwaar.', 'Meer snoozen?' },
				options = {
					{ label = '\"Snoozen is goed voor de huid!\"', outcome = 'dodge', points = 0 },
					{ label = '\"NEIN!\"', outcome = 'hit', points = 1 },
				},
			},
			{
				prompt = { 'Het wordt lichter en de ogen frisser.', },
				options = {
					{ label = '\"Ik word wekker van de wakker!\"', outcome = 'hit', points = 1 },
					{ label = '\"School is stom.\"', outcome = 'dodge', points = 0 },
				},
			},
		},
		rewards = {
			{ { stat = 'makeup', add = 2 } },
			{ { stat = 'rust', add = 1 }, { stat = 'planning', add = 1 }, { stat = 'makeup', add = 1 } },
			{ { stat = 'planning', add = 1 }, { stat = 'rust', add = 1 }, { stat = 'opdekin', add = 1 } },
			{ { stat = 'planning', add = 2 }, { stat = 'rust', add = 2 }, { stat = 'opdekin', add = 2 } },
		},
		next = 'after_combat_wekker',
	},

	after_combat_wekker = {
		kind = 'dialogue',
		bg = rom.image_ochtendpijn_addr,
		typed = true,
		pages = {
			{ 'De wekker is verslagen...', 'Tijd voor de volgende uitdaging.' },
			{ speaker = 'maya', '"Waar is mijn andere sok?"' },
			{ 'In haar schoen. Maya grist haar tas mee.' },
		},
		next = 'overgang_tuesday_school',
	},

	overgang_tuesday_school = {
		kind = 'fade',
		next = 'tuesday_schoolday',
	},

	tuesday_schoolday = {
		kind = 'dialogue',
		bg = rom.image_klas_dinsdag_addr,
		typed = true,
		pages = {
			{ 'Net voor de bel ploft Maya op haar stoel.' },
			{ 'De juf schrijft een som op het bord.', 'Iedereen knikt. Maya ook.' },
			{ speaker = 'maya', '"Euh... waar komt die zeven vandaan?"' },
			{ 'Achter haar slaken zes mensen tegelijk een zucht van opluchting.' },
		},
		next = 'overgang_tuesday_afternoon',
	},

	overgang_tuesday_afternoon = {
		kind = 'transition',
		day = 2, period = 'AFTERNOON',
		label = 'TUESDAY AFTERNOON',
		next = 'huiswerk',
	},

	huiswerk = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'Na school kiepert Maya haar tas leeg op het bureau.' },
			{ 'Ze maakt de som van vanmorgen nog eens.', 'Zonder te spieken.' },
			{ speaker = 'maya', '"Zeven!"' },
			{ 'Ze zet er een krul bij.', 'De juf is er nu toch niet.' },
		},
		next = 'overgang_tuesday_evening',
	},

	overgang_tuesday_evening = {
		kind = 'transition',
		day = 2, period = 'EVENING',
		label = 'TUESDAY EVENING',
		next = 'tuesday_evening',
	},

	tuesday_evening = {
		kind = 'dialogue',
		bg = rom.image_kamer_avond_addr,
		typed = true,
		pages = {
			{ 'Morgen is de toets.', 'Maya overhoort zichzelf nog één keer.' },
			{ speaker = 'maya', '"Mevrouw, mag ik ook een andere vraag?"' },
			{ speaker = 'maya', '"Nee, Maya."' },
		},
		extended_pages = {
			{ 'Het huiswerk is af. De toets is pas donderdag.', 'Er is nog een hele avond over.' },
		},
		next = 'overgang_tuesday_night',
		extended_next = 'tuesday_evening_choice',
	},

	tuesday_evening_choice = {
		kind = 'choice',
		bg = rom.image_kamer_avond_addr,
		prompt = { 'Dinsdagavond. Wat doe je?' },
		options = {
			{
				label = '\"Ik studeer. Met timer. Ik ben volwassen.\"',
				effects = {
					{ stat = 'planning', add = 2 },
					{ stat = 'opdekin', add = 1 },
					{ stat = 'rust', add = 1 },
				},
				result_pages = {
					{ 'Je zet een timer.', '45 minuten.', 'Niet meer, niet minder.' },
					{ speaker = 'maya', '"Oké. School eerst."', '"Ik neem het op de kin."' },
					{ 'Planning +2', 'Opdekin +1', 'Rust +1' },
				},
				next = 'overgang_tuesday_evening_study',
			},
			{
				label = '\"Ik ga even Persona 4 spelen. Dat is ook sociale vorming.\"',
				effects = {
					{ stat = 'rust', add = 2 },
					{ stat = 'planning', add = -1 },
					{ stat = 'opdekin', add = -1 },
				},
				result_pages = {
					{ 'Je start Persona 4 op.', 'De stress smelt weg...' },
					{ '...en de planning ook.', 'Maar ja.', 'Prioriteiten.' },
					{ 'Rust +2', 'Planning -1', 'Opdekin -1' },
				},
				next = 'overgang_tuesday_evening_gamen',
			},
			{
				label = '\"Ik optimaliseer mijn make-up. Getimed. Geen twijfel-lus.\"',
				effects = {
					{ stat = 'makeup', add = 1 },
					{ stat = 'planning', add = 1 },
					{ stat = 'rust', add = 1 },
				},
				result_pages = {
					{ 'Je legt alles klaar.', 'Timer aan.', 'Geen "nog even".' },
					{ speaker = 'maya', '"Glow, maar getimed."', '"En nog tijd over ook."' },
					{ 'Make-up +1', 'Planning +1', 'Rust +1' },
				},
				next = 'overgang_tuesday_evening_makeup',
			},
		},
	},

	overgang_tuesday_evening_study = {
		kind = 'fade',
		next = 'tuesday_evening_study',
	},

	tuesday_evening_study = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'Je kijkt naar je planning.', 'Het is saai.', 'Dat is het punt.' },
			{ 'Je doet een paar oefeningen.', 'Niet perfect.', 'Wel gedaan.' },
			{ speaker = 'maya', '"Awel."', '"Dat was eigenlijk... oké."' },
		},
		next = 'overgang_tuesday_night',
	},

	overgang_tuesday_evening_gamen = {
		kind = 'fade',
		next = 'tuesday_evening_gamen',
	},

	tuesday_evening_gamen = {
		kind = 'dialogue',
		bg = rom.image_gamen_addr,
		typed = true,
		pages = {
			{ 'Je gamet.', 'Het is heerlijk.' },
			{ 'Je brein:', '"Nog één dungeon."', 'Jij:', '"Nog één dungeon."' },
			{ 'Dan kijk je op de klok.', 'Oei.' },
		},
		next = 'overgang_tuesday_night',
	},

	overgang_tuesday_evening_makeup = {
		kind = 'fade',
		next = 'tuesday_evening_makeup',
	},

	tuesday_evening_makeup = {
		kind = 'dialogue',
		bg = rom.image_badkamer_makeup_addr,
		typed = true,
		pages = {
			{ 'Alles ligt klaar.', 'Het voelt bijna professioneel.' },
			{ 'Je doet een routine.', 'Strak.', 'Getimed.' },
			{ 'Geen spiegel-lus.', 'Geen "nog even".', 'Winst.' },
		},
		next = 'overgang_tuesday_night',
	},

	overgang_tuesday_night = {
		kind = 'transition',
		day = 2, period = 'NIGHT',
		label = 'TUESDAY NIGHT',
		next = 'tuesday_night',
	},

	tuesday_night = {
		kind = 'dialogue',
		bg = rom.image_slaap_n_addr,
		typed = true,
		pages = {
			{ 'Maya ligt te slapen.', 'Lekker te ronken.' },
			{ 'Haar wekker ook. Die heeft een zware dag gehad.' },
		},
		next = 'overgang_classic_toetsdag',
		extended_next = 'overgang_wednesday_morning',
	},

	-- WEDNESDAY – Extended
	overgang_wednesday_morning = {
		kind = 'transition',
		day = 3, period = 'MORNING',
		label = 'WEDNESDAY MORNING',
		next = 'wednesday_schoolday',
	},

	wednesday_schoolday = {
		kind = 'dialogue',
		bg = rom.image_klas_woensdag_addr,
		typed = true,
		pages = {
			{ 'Woensdagochtend. De juf deelt een oefentoets uit.' },
			{ '"Maak thuis wat je nog moeilijk vindt.', 'Morgen komt er net zo eentje."' },
			{ 'Maya kijkt om zich heen.', 'Iedereen is al aan het schrijven.' },
			{ speaker = 'maya', '"Hoe weten die nu al wat ik moeilijk vind?"' },
		},
		next = 'overgang_wednesday_afternoon',
	},

	overgang_wednesday_afternoon = {
		kind = 'transition',
		day = 3, period = 'AFTERNOON',
		label = 'WEDNESDAY AFTERNOON',
		next = 'woensdag_schoolplein',
	},

	woensdag_schoolplein = {
		kind = 'dialogue',
		bg = rom.image_vriendin_addr,
		typed = true,
		pages = {
			{ speaker = 'maya', '"Jij had zeker alles al af?"' },
			{ speaker = 'vriendin', '"Ik? Ik heb drie keer mijn naam geschreven.', 'Met drie verschillende pennen."' },
			{ speaker = 'vriendin', '"Heb jij trouwens de achterkant gezien?"' },
			{ 'Maya draait het blad om.' },
			{ speaker = 'maya', '"Awel. Nu wel."' },
		},
		next = 'overgang_berg',
	},

	overgang_berg = {
		kind = 'fade',
		next = 'huiswerkberg',
	},

	huiswerkberg = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'Thuis legt Maya de oefentoets naast haar schrift.', 'Ze pakt er even haar boek bij.' },
			{ 'En haar andere schrift. En de losse blaadjes.', 'En het boek waar die blaadjes uit vielen.' },
			{ 'Ergens onder de stapel gaat haar telefoon af.' },
			{ speaker = 'stem', '"Maya kan nu niet opnemen."', '"Ze heeft het DRUK."' },
			{ speaker = 'maya', '"Pardon?!"' },
		},
		next = 'combat_huiswerkberg',
	},

	combat_huiswerkberg = {
		kind = 'combat',
		monster_imgid = rom.image_monster_huiswerkberg_addr,
		rounds = {
			{
				prompt = { 'De Huiswerkberg groeit!', 'Waar begin je?' },
				options = {
					{ label = 'Ik zoek eerst mijn bureau.', outcome = 'hit', points = 1 },
					{ label = 'Ik haal er een atlas bij.', outcome = 'dodge', points = 0 },
				},
			},
			{
				prompt = { 'Een lawine van losse blaadjes!', 'Wat had de juf ook alweer gezegd?' },
				options = {
					{ label = 'ALLES! Ook de inhoudsopgave!', outcome = 'dodge', points = 0 },
					{ label = 'Alleen wat ik moeilijk vind.', outcome = 'hit', points = 1 },
				},
			},
			{
				prompt = { 'De berg fluistert: "Alles gehad?"', 'Eén blaadje ligt nog op tafel.' },
				options = {
					{ label = 'Snel weg voor hij zich bedenkt.', outcome = 'dodge', points = 0 },
					{ label = 'Ik draai het om.', outcome = 'hit', points = 1 },
				},
			},
		},
		rewards = {
			{ { stat = 'rust', add = -1 } },
			{ { stat = 'planning', add = 1 } },
			{ { stat = 'planning', add = 1 }, { stat = 'rust', add = 1 } },
			{ { stat = 'planning', add = 1 }, { stat = 'rust', add = 1 }, { stat = 'opdekin', add = 1 } },
		},
		next = 'after_combat_huiswerkberg',
	},

	after_combat_huiswerkberg = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'De berg is geslonken tot één vel papier.', 'Onder het vel ligt haar telefoon.' },
			{ 'Eén gemiste oproep. Een berichtje van haar vriendin:' },
			{ speaker = 'vriendin', '"Zullen we elkaar straks overhoren?"' },
		},
		next = 'overgang_wednesday_evening',
	},

	overgang_wednesday_evening = {
		kind = 'transition',
		day = 3, period = 'EVENING',
		label = 'WEDNESDAY EVENING',
		next = 'wednesday_evening_choice',
	},

	wednesday_evening_choice = {
		kind = 'choice',
		bg = rom.image_kamer_avond_addr,
		prompt = { 'De telefoon gaat. Je vriendin!', 'Wat zeg je?' },
		options = {
			{
				label = '"Jij één vraag, ik één vraag."',
				effects = {
					{ stat = 'planning', add = 2 },
					{ stat = 'opdekin', add = 1 },
					{ stat = 'rust', add = 1 },
				},
				result_pages = {
					{ speaker = 'vriendin', '"Waar komt die zeven vandaan?"' },
					{ 'Maya legt het uit. Halverwege merkt ze dat ze het snapt.' },
					{ 'Planning +2', 'Opdekin +1', 'Rust +1' },
				},
				next = 'overgang_wednesday_night',
			},
			{
				label = '"Kunnen we ook gewoon even kletsen?"',
				effects = {
					{ stat = 'rust', add = 2 },
					{ stat = 'planning', add = -2 },
					{ stat = 'opdekin', add = -1 },
				},
				result_pages = {
					{ 'Een uur later weten ze precies wie er verliefd is op wie.' },
					{ speaker = 'maya', '"Jammer dat ze DAT morgen niet vragen."' },
					{ 'Rust +2', 'Planning -2', 'Opdekin -1' },
				},
				next = 'overgang_wednesday_night',
			},
			{
				label = '"Zullen we morgen samen naar binnen gaan?"',
				effects = {
					{ stat = 'makeup', add = 1 },
					{ stat = 'planning', add = 1 },
					{ stat = 'rust', add = 1 },
				},
				result_pages = {
					{ speaker = 'vriendin', '"Ja! Trek je die rode trui aan? Dan zie ik je zo."' },
					{ 'Maya legt haar trui klaar. Eén zorg minder.' },
					{ 'Make-up +1', 'Planning +1', 'Rust +1' },
				},
				next = 'overgang_wednesday_night',
			},
		},
	},

	overgang_wednesday_night = {
		kind = 'transition',
		day = 3, period = 'NIGHT',
		label = 'WEDNESDAY NIGHT',
		next = 'wednesday_night',
	},

	wednesday_night = {
		kind = 'dialogue',
		bg = rom.image_slaap_n_addr,
		typed = true,
		pages = {
			{ 'Maya telt schaapjes.', 'Bij zeven valt ze in slaap.' },
		},
		next = 'overgang_thursday_morning',
	},

	-- Toetsdag: woensdag in Classic, donderdag in Extended.
	overgang_classic_toetsdag = {
		kind = 'transition',
		day = 3, period = 'MORNING',
		label = 'WEDNESDAY MORNING',
		next = 'toetsdag',
	},

	overgang_thursday_morning = {
		kind = 'transition',
		day = 4, period = 'MORNING',
		label = 'THURSDAY MORNING',
		next = 'toetsdag',
	},

	toetsdag = {
		kind = 'dialogue',
		bg = rom.image_kamer_ochtend_ubertoets_addr,
		typed = true,
		pages = {
			{ 'Vandaag is de toets!', 'Maya is zowaar wakker voor de wekker.' },
			{ 'Tas: check.', 'Notities: check.', 'Rust: ongeveer.' },
			{ speaker = 'maya', '"Ik heb nog zéker vijf minuten."' },
		},
		next = 'overgang_spiegel',
	},

	overgang_spiegel = {
		kind = 'fade',
		next = 'spiegel',
	},

	spiegel = {
		kind = 'dialogue',
		bg = rom.image_badkamer_makeup_addr,
		typed = true,
		pages = {
			{ 'De dodelijkste strijd gaat beginnen!' },
			{ 'Het allerbelangrijkste wat er moet gebeuren...' },
			{ 'Het opmaken voor de toets!' },
		},
		next = 'combat_spiegel',
	},

	combat_spiegel = {
		kind = 'combat',
		monster_imgid = rom.image_monster_spiegel_addr,
		rounds = {
			{
				prompt = { 'Wat wordt het vandaag?', 'Extra eyeliner of lipstick?' },
				options = {
					{ label = '\"Extra eyeliner.\"', outcome = 'dodge', points = 0 },
					{ label = '\"Extra lipstick.\"', outcome = 'dodge', points = 0 },
				},
			},
			{
				prompt = { 'Oei, een puistje!', 'Meer make-up?' },
				options = {
					{ label = '\"Boeuh!\"', outcome = 'hit', points = 1 },
					{ label = '\"Ubermake-up!\"', outcome = 'dodge', points = 0 },
				},
			},
			{
				prompt = { 'Je mag jezelf nu wel vertonen op school.', 'Maar het is nog niet genoeg!' },
				options = {
					{ label = '\"MEER MAKE-UP!\"', outcome = 'dodge', points = 0 },
					{ label = '\"Ik luister naar mijn moeder.\"', outcome = 'hit', points = 1 },
				},
			},
		},
		rewards = {
			{ { stat = 'makeup', add = 3 } },
			{ { stat = 'makeup', add = 3 } },
			{ { stat = 'makeup', add = 3 }, { stat = 'planning', add = 1 }, { stat = 'rust', add = 1 } },
		},
		next = 'after_combat_spiegel',
	},

	after_combat_spiegel = {
		kind = 'dialogue',
		bg = rom.image_badkamer_spiegel_addr,
		typed = true,
		pages = {
			{ 'YES, JE ZIET ER WEER GOED UIT!' },
			{ 'Maya kijkt op de klok.' },
			{ speaker = 'maya', '"HOEZO waren dat vijf minuten?!"' },
			{ 'Tas mee. Deur dicht. RENNEN!' },
		},
		next = 'overgang_toets',
		extended_next = 'overgang_schoolpoort',
	},

	overgang_schoolpoort = {
		kind = 'fade',
		next = 'schoolpoort',
	},

	schoolpoort = {
		kind = 'dialogue',
		bg = rom.image_schoolpoort_klok_addr,
		typed = true,
		pages = {
			{ 'Voor de schoolpoort hangen er allemaal klokken.' },
			{ 'En het zijn geen kerkklokken!' },
			{ 'Het lijkt meer symbolisch,', 'alsof je wordt veroordeeld!' },
			{ speaker = 'stem', '"Welkom, Maya. Je bent net op..."' },
			{ speaker = 'vriendin', '"TIJD! Kom mee!"' },
			{ 'Ze trekken samen een sprintje naar de klas.' },
		},
		next = 'overgang_toets',
	},

	overgang_toets = {
		kind = 'fade',
		next = 'toets',
	},

	toets = {
		kind = 'dialogue',
		bg = rom.image_toets_addr,
		typed = true,
		pages = {
			{ 'Maya zit in de klas, klaar voor de toets.' },
			{ 'Ze voelt zich goed voorbereid.' },
			{ 'De toets begint...' },
			{ 'Nu tijd voor combat...' },
			{ 'Maar de Sint faalt met goede voorbereiding en skipt dit gedeelte van het spel...' },
		},
		extended_pages = {
			{ 'Precies op de bel schuift Maya haar stoel aan.', 'De juf deelt de toets uit.' },
			{ 'De klok aan de muur staat al sinds september op tien over één.' },
			{ 'Nu begint ze te tikken.', 'Dezelfde stem als bij de poort fluistert:' },
			{ speaker = 'stem', '"Ach, die eerste vraag kan ook wel later."' },
			{ speaker = 'maya', '"Wie BEN jij?"' },
			{ speaker = 'stem', '"Ik ben Heer Later..."', '"En ik BEN de Eindtoets!!"' },
		},
		next = 'overgang_ordeel_des_sints',
		extended_next = 'combat_heer_later',
	},

	combat_heer_later = {
		kind = 'combat',
		monster_imgid = rom.image_monster_heer_later_addr,
		rounds = {
			{
				prompt = { 'EINDTOETS MODE.', 'Je ziet ALLE vragen ineens.', 'Je brein wil alles tegelijk lezen.' },
				options = {
					{ label = '\"Ik scan alles tegelijk. Maya speedrun!\"', outcome = 'dodge', points = 0 },
					{ label = '\"Vraag 1. Gewoon. Alsof ik normaal ben.\"', outcome = 'hit', points = 1 },
				},
			},
			{
				prompt = { 'Vragen RNG!!', 'Vraag 12 kijkt je aan.', 'Vraag 2 lacht: "Ik ben easy..."' },
				options = {
					{ label = '\"Easy eerst. Ik maak cirkels. Ik ben slim.\"', outcome = 'hit', points = 1 },
					{ label = '\"Ik spring random. YOLO.\"', outcome = 'dodge', points = 0 },
				},
			},
			{
				prompt = { 'Twijfel-aanval!', '"Maar thuis deed ik dit anders..."', 'Je gum-hand jeukt.' },
				options = {
					{ label = '\"NEIN! Ik vertrouw mijn huiswerk.\"', outcome = 'hit', points = 1 },
					{ label = '\"Ik gum tot het papier boos is.\"', outcome = 'dodge', points = 0 },
				},
			},
			{
				prompt = { '"Zit mijn haar wel goed?!"', 'Iedereen ziet er ineens beter uit. (NEE...)' },
				options = {
					{ label = '\"Das weise ich innerlich komplett zuruck.\"', outcome = 'hit', points = 1 },
					{ label = '\"Even mijn haar checken in het raam.\"', outcome = 'dodge', points = 0 },
				},
			},
			{
				prompt = { 'TIK TOK.', 'Nog 5 minuten.', 'Heer Later fluistert: "Je hebt toch al een onvoldoende..."' },
				options = {
					{ label = '\"Ik accepteer dat het leven een hel is.\"', outcome = 'dodge', points = 0 },
					{ label = '\"En dan gezeik van mijn moeder?! AFMAKEN.\"', outcome = 'hit', points = 1 },
				},
			},
		},
		rewards = {
			-- 0 punten
			{ { stat = 'planning', add = -1 }, { stat = 'rust', add = -1 } },
			-- 1 punt
			{ { stat = 'opdekin', add = 1 } },
			-- 2 punten
			{ { stat = 'planning', add = 1 }, { stat = 'rust', add = 1 } },
			-- 3 punten
			{ { stat = 'planning', add = 2 }, { stat = 'opdekin', add = 1 } },
			-- 4 punten
			{ { stat = 'planning', add = 2 }, { stat = 'rust', add = 2 }, { stat = 'makeup', add = 1 } },
			-- 5 punten
			{ { stat = 'planning', add = 3 }, { stat = 'rust', add = 2 }, { stat = 'opdekin', add = 2 }, { stat = 'makeup', add = 1 } },
		},
		next = 'after_combat_heer_later',
	},

	after_combat_heer_later = {
		kind = 'dialogue',
		bg = rom.image_toets_addr,
		typed = true,
		pages = {
			{ 'Heer Later wankelt. De klokken vallen stil.', 'Maya hoort weer potloden krassen.' },
			{ '"Nog één minuut!"' },
			{ 'Maya draait het blad om.', 'Eén laatste som.' },
			{ speaker = 'maya', '"Zeven."' },
			{ 'Ze levert in. Met trillende hand, maar ze levert in.' },
		},
		next = 'overgang_thursday_afternoon',
	},

	overgang_thursday_afternoon = {
		kind = 'transition',
		day = 4, period = 'AFTERNOON',
		label = 'THURSDAY AFTERNOON',
		next = 'na_de_toets',
	},

	na_de_toets = {
		kind = 'dialogue',
		bg = rom.image_vriendin_addr,
		typed = true,
		pages = {
			{ speaker = 'vriendin', '"En? De achterkant?"' },
			{ speaker = 'maya', '"Gezien! En jij?"' },
			{ speaker = 'vriendin', '"Ik heb er voor de zekerheid ook mijn naam op gezet."' },
		},
		next = 'overgang_thursday_evening',
	},

	overgang_thursday_evening = {
		kind = 'transition',
		day = 4, period = 'EVENING',
		label = 'THURSDAY EVENING',
		next = 'pakjesavond',
	},

	pakjesavond = {
		kind = 'dialogue',
		bg = rom.image_kamer_avond_addr,
		typed = true,
		pages = {
			{ 'Thuis ligt er een envelop op het bureau.', 'In keurige krulletters staat er: MAYA.' },
			{ 'Voorop staat maar één vraag:', '"Heb je wel goed gekeken?"' },
			{ 'Maya draait de envelop om.' },
			{ speaker = 'sint', '"Hoera! Eindelijk iemand die de achterkant leest!"' },
			{ speaker = 'maya', '"Zit u nu IN die envelop?!"' },
		},
		next = 'overgang_ordeel_des_sints',
	},

	-- =====================
	-- ENDING
	-- =====================
	overgang_ordeel_des_sints = {
		kind = 'transition',
		label = 'ORDEEL DES SINTS',
		transition_style = 'ending',
		next = 'ending',
	},

	ending = {
		speaker = 'sint',
		kind = 'dialogue',
		bg = rom.image_sint_blij_addr,
		typed = true,
		pages = {
			{ 'Maya, dat heb je toch weer redelijk gedaan!' },
			{ 'Je hebt dapper gestreden tegen twee verschrikkelijke verleidingen:' },
			{ 'de gruwelijke snooze', 'en de afgrijselijke make-upspiegel!' },
			{ 'Ik ben trots op je!', 'Dit zal jouw toekomst zeker ten goede komen.' },
		},
		extended_pages = {
			{ '"Welnee. Ik sta al tien minuten achter je."' },
			{ '"Eens kijken... de wekker, de Huiswerkberg, de spiegel en Heer Later."' },
			{ '"Vier tegenstanders! En wat was nu het moeilijkste?"' },
			{ speaker = 'maya', '"Mijn andere sok vinden."' },
			{ '"Dat dacht ik al. Kijk straks maar eens in je schoen."' },
			{ '"Maar eerst... het Grote Boek!"' },
		},
		next = 'theend',
	},

	theend = {
		kind = 'ending',
		bg = rom.image_sint_blij_addr,
	},

	__inline_dialogue = {
		kind = 'dialogue_inline',
		typed = true,
	},
}
