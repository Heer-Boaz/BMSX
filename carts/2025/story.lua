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
			{ speaker = 'vriendin', 'Morgen is er een belangrijke toets.', 'Je moet goed voorbereid zijn.' },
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
					{ 'Je "vriendin" zucht.', 'Gelukkig bestaat ze niet echt.' },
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
			{ '"Gelukkig hebben ze daarom snooze uitgevonden."', 'Maar is dat wel verstandig met een toets vandaag?' },
			verleiding,
		},
		extended_pages = {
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
		},
		next = 'overgang_spiegel',
		extended_next = 'overgang_tuesday_afternoon',
	},

	overgang_spiegel = {
		kind = 'fade',
		next = 'spiegel',
	},

	overgang_tuesday_afternoon = {
		kind = 'transition',
		day = 2, period = 'AFTERNOON',
		label = 'TUESDAY AFTERNOON',
		next = 'tuesday_schoolday',
	},

	tuesday_schoolday = {
		kind = 'dialogue',
		bg = rom.image_klas_dinsdag_addr,
		typed = true,
		pages = {
			{ 'Maya zit in de klas.', 'Ze probeert echt te volgen.' },
			{ 'De mist fluistert: "Later is ook een plan..."', 'Maar Maya schrijft tóch dingen op.' },
			{ 'School voelt ineens als een quest.', 'Geen cutscene. Geen skip.' },
		},
		next = 'overgang_tuesday_evening',
	},

	overgang_tuesday_evening = {
		kind = 'transition',
		day = 2, period = 'EVENING',
		label = 'TUESDAY EVENING',
		next = 'tuesday_evening_choice',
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
					{ speaker = 'maya', '"Glow, maar getimed."', '"Ik ben geen spiegel-slachtoffer."' },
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
			{ 'De mist wacht geduldig.', 'Zoals altijd.' },
			{ 'Morgen:', 'de Spiegel.' },
		},
		next = 'overgang_wednesday_morning',
	},

	overgang_wednesday_morning = {
		kind = 'transition',
		day = 3, period = 'MORNING',
		label = 'WEDNESDAY MORNING',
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
			{ 'Nu voorbereiden op de toets!' },
		},
		next = 'overgang_huiswerk',
	},

	overgang_huiswerk = {
		kind = 'fade',
		next = 'huiswerk',
	},

	huiswerk = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'Nadat Maya dapper heeft gestreden tegen haar wekker en spiegel...' },
			{ 'besluit Maya zich verstandig voor te bereiden op de toets!' },
			{ 'Nu tijd voor school.' },
		},
		next = 'overgang_toets',
		extended_next = 'overgang_wednesday_afternoon',
	},

	overgang_toets = {
		kind = 'transition',
		day = 2, period = 'AFTERNOON',
		label = 'TUESDAY AFTERNOON',
		next = 'toets',
	},

	toets = {
		kind = 'dialogue',
		bg = rom.image_klas1_addr,
		typed = true,
		pages = {
			{ 'Maya zit in de klas, klaar voor de toets.' },
			{ 'Ze voelt zich goed voorbereid.' },
			{ 'De toets begint...' },
			{ 'Nu tijd voor combat...' },
			{ 'Maar de Sint faalt met goede voorbereiding en skipt dit gedeelte van het spel...' },
		},
		next = 'overgang_ordeel_des_sints',
	},

	overgang_wednesday_afternoon = {
		kind = 'transition',
		day = 3, period = 'AFTERNOON',
		label = 'WEDNESDAY AFTERNOON',
		next = 'wednesday_schoolday',
	},

	wednesday_schoolday = {
		kind = 'dialogue',
		bg = rom.image_klas_woensdag_addr,
		typed = true,
		pages = {
			{ 'Maya zit in de klas.', 'Ze voelt zich… verrassend aanwezig.' },
			{ 'Oké. Nog steeds duizend gedachten.', 'Maar minder in paniek.' },
			{ 'Morgen is het zover:', 'de ubertoets.' },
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
		prompt = { 'Laatste avond voor de ubertoets. Wat doe je?' },
		options = {
			{
				label = '\"Microtaken. Checklist. Ik ga full nerd.\"',
				effects = {
					{ stat = 'planning', add = 2 },
					{ stat = 'opdekin', add = 1 },
					{ stat = 'rust', add = 1 },
				},
				result_pages = {
					{ 'Je knipt alles in kleine stukjes.', '10 min dit, 15 min dat.' },
					{ 'Je brein:', '"SAAI!"', 'Jij:', '"NEIN."' },
					{ 'Planning +2', 'Opdekin +1', 'Rust +1' },
				},
				next = 'overgang_wednesday_evening_study',
			},
			{
				label = '\"Ik verdien ontspanning. Persona 4, kom mij halen.\"',
				effects = {
					{ stat = 'rust', add = 2 },
					{ stat = 'planning', add = -2 },
					{ stat = 'opdekin', add = -1 },
				},
				result_pages = {
					{ 'Je gaat gamen.', 'Het is heerlijk.' },
					{ 'Tot je denkt:', '"Morgen… is morgen."', 'En morgen is… morgen.' },
					{ 'Rust +2', 'Planning -2', 'Opdekin -1' },
				},
				next = 'overgang_wednesday_evening_gamen',
			},
			{
				label = '\"Outfit klaar. Haar oké. Morgen geen spiegel-paniek.\"',
				effects = {
					{ stat = 'makeup', add = 1 },
					{ stat = 'planning', add = 1 },
					{ stat = 'rust', add = 1 },
				},
				result_pages = {
					{ 'Je legt alles klaar.', 'Alsof je morgen-Maya een cadeautje geeft.' },
					{ 'Geen twijfel-lus.', 'Geen kleding-crisis.', 'Geen haar-paniek.' },
					{ 'Make-up +1', 'Planning +1', 'Rust +1' },
				},
				next = 'overgang_wednesday_evening_makeup',
			},
		},
	},

	overgang_wednesday_evening_study = {
		kind = 'fade',
		next = 'wednesday_evening_study',
	},

	wednesday_evening_study = {
		kind = 'dialogue',
		bg = rom.image_huiswerk_addr,
		typed = true,
		pages = {
			{ 'Je herhaalt nog eens.', 'Niet alles.', 'Maar genoeg.' },
			{ 'Je maakt een mini-plan voor morgen.', 'Vraag 1 eerst.', 'Altijd.' },
			{ speaker = 'maya', '"Oké."', '"Ik ben klaar. Klaar is klaar."' },
		},
		next = 'overgang_wednesday_night',
	},

	overgang_wednesday_evening_gamen = {
		kind = 'fade',
		next = 'wednesday_evening_gamen',
	},

	wednesday_evening_gamen = {
		kind = 'dialogue',
		bg = rom.image_gamen_addr,
		typed = true,
		pages = {
			{ 'Je gamet.', 'Het werkt… even.' },
			{ 'Dan komt die gedachte:', '"Morgen is echt."', 'En je voelt het in je maag.' },
			{ 'Je stopt.', 'Te laat.', 'Maar je stopt.' },
		},
		next = 'overgang_wednesday_night',
	},

	overgang_wednesday_evening_makeup = {
		kind = 'fade',
		next = 'wednesday_evening_makeup',
	},

	wednesday_evening_makeup = {
		kind = 'dialogue',
		bg = rom.image_badkamer_makeup_addr,
		typed = true,
		pages = {
			{ 'Je checkt je outfit.', 'Je checkt je haar.', 'Eén keer.' },
			{ 'Je legt alles klaar.', 'En je spreekt jezelf streng toe:' },
			{ speaker = 'maya', '"Morgen geen vergelijkings-olympics."', '"Ik ben geen spreadsheet."' },
		},
		next = 'overgang_wednesday_night',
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
			{ 'Maya slaapt.', 'Dit keer met minder chaos in haar hoofd.' },
			{ 'Maar de mist is niet weg.', 'Die spaart zich op.' },
			{ 'Morgen:', 'de Eindtoets.' },
		},
		next = 'overgang_thursday_morning',
	},

	overgang_thursday_morning = {
		kind = 'transition',
		day = 4, period = 'MORNING',
		label = 'THURSDAY MORNING',
		next = 'thursday_morning',
	},

	thursday_morning = {
		kind = 'dialogue',
		bg = rom.image_kamer_ochtend_ubertoets_addr,
		typed = true,
		pages = {
			{ 'Ubertoets-dag.', 'Maya staat op.' },
			{ 'Tas: check.', 'Notities: check.', 'Rust: ongeveer.' },
			{ 'Make-up: buff.', 'Planning: weapon.', 'Opdekin: armor.' },
			{ 'Tijd om naar school te gaan.' },
		},
		next = 'overgang_schoolpoort',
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
			{ 'Voor de schoolpoort hangen er allemaal klokken.',},
			{ 'En het zijn geen kerkklokken!' },
			{ 'Het lijkt meer symbolisch,', 'alsof je wordt veroordeeld!' },
			{ 'Papier ritselt in de lucht.', 'Alsof de toets al bestaat vóór je binnen bent.' },
			{ speaker = 'stem', '"Welkom, Maya."'},
			{ '"Ik ben Heer Later..."', '"En ik BEN de Eindtoets!!"' },
		},
		next = 'combat_heer_later',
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
		bg = rom.image_schoolpoort_klok_addr,
		typed = true,
		pages = {
			{ 'Heer Later wankelt.', 'De klokken vallen op de grond.' },
			{ speaker = 'maya', '"Awel."', '"Dat was dus de toets."' },
			{ 'Ze levert in.', 'Met trillende hand, maar ze levert in.' },
			{ 'En nu wachten op de...' },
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
