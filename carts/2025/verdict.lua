local theme<const> = require('theme')
local background<const> = require('background')
local box<const> = require('dialogue_box')
local game_text<const> = require('game_text')
local timeline<const> = require('cartlib/timeline/timeline')
local typography<const> = require('pietsona_font')
local layout<const> = typography.layout
local smoothstep<const> = require('cartlib/easing').smoothstep
local session<const> = require('session')
local story<const> = require('story')
local verdict<const> = {}

local rows<const> = { 'planning', 'opdekin', 'rust', 'makeup' }
local names<const> = { layout('Planning'), layout('Op-de-kin'), layout('Rust'), layout('Make-up') }
local heading<const> = typography.heading('HET GROTE BOEK')
local total_label<const> = typography.heading('TOTAAL')
local more<const> = layout('Ⓐ Verder')
local done<const> = layout('Ⓐ Titelscherm')
local paper<const> = 0xffffedc6
local wax<const> = 0xffb01936
local shadow<const> = 0xff690f30
local stamp_frame<const> = 79
local last_frame<const> = 105

-- The seal uses five rows of chunky gold lettering, scaled with the stamp.
local endings<const> = {
	['A'] = {
		letter = { 14,17,31,17,17 },
		title = layout('Ending A - Klokmeester: Stijlvol en Stabiel'),
		range = layout('Totaal >= 6'),
		lines = {
			layout('Maya is op tijd, voorbereid, en straalt'),
			layout('zonder stress.'),
			layout("School is leidend, en extra's passen ernaast."),
		},
	},
	['B'] = {
		letter = { 30,17,30,17,30 },
		title = layout('Ending B - School op de rails'),
		range = layout('Totaal 2-5'),
		lines = {
			layout('Maya levert op tijd in en is redelijk rustig.'),
			layout('Make-up is "goed genoeg" en geen tijddief meer.'),
		},
	},
	['C'] = {
		letter = { 15,16,16,16,15 },
		title = layout('Ending C - Bijna, maar net niet'),
		range = layout('Totaal <= 1'),
		lines = {
			layout('Maya levert de toets op het nippertje in.'),
			layout('Maya leert: zonder voorbereiding wint de mist.'),
		},
	},
}

local animate<const> = function(target, frame)
	if frame == 0 or target.verdict.frame < 18 then
		target.background:set_presentation_origin(88*smoothstep(frame/18), 0)
	end
	target.verdict.frame = frame
	target.skip_hint.visible = frame < last_frame
end

local question<const> = { 'Terug naar het titelscherm?' }
local answers<const> = { { label = 'Nee' }, { label = 'Ja' } }
local immediate<const> = { typed = false, snap = true }

local cancel_return<const> = function(self)
	self:emit('menu.cancel')
	return '/ending/reading'
end

local confirm_return<const> = function(self)
	if self.choice_index == 1 then return cancel_return(self) end
	self:emit('menu.confirm')
	self.session = session.new()
	return '/boot'
end

verdict.state = {
	timelines = {
		verdict = { def = {
			phase = 'presentation', frames = timeline.range(last_frame+1),
			frame_duration = 33, playback_mode = 'once', apply = animate,
		} },
	},
	entering_state = function(self)
		game_text.clear(self)
		background.show(self.background, story[self.session.node_id].bg)
		local book<const> = self.verdict
		local stats<const> = self.session.stats
		local total = 0
		local peak = 1
		book.values = {}
		for i = 1, #rows do
			local score<const> = stats[rows[i]]
			total = total + score
			peak = math.max(peak, math.abs(score))
			book.values[i] = layout(tostring(score))
		end
		book.stats = stats
		book.scale = 48/peak
		book.total = layout(tostring(total))
		book.rank = total <= 1 and 'C' or total <= 5 and 'B' or 'A'
		book.epilogue = false
		book.owner.visible = true
	end,
	initial = 'reading',
	states = {
		reading = {
			input_eval = 'first',
			input_event_handlers = {
				{
					pattern = 'b[jp]',
					go = function(self)
						if self.verdict.frame < last_frame then self.timelines:seek_to_end('verdict') end
					end,
				},
				{
					pattern = 'confirm[jp]',
					go = function(self)
						if self.verdict.frame ~= last_frame then return end
						if self.verdict.epilogue then return '/ending/confirm_return' end
						self.verdict.epilogue = true
					end,
				},
			},
		},
		confirm_return = {
			entering_state = function(self)
				self:emit('menu.confirm')
				self.verdict.confirming = true
				self.text_main:set_text(question, immediate)
				game_text.set_choices(self, answers)
				box.layout(self, nil, self.text_choice)
				box.slide(self, 0)
			end,
			initial = 'choosing',
			states = { choosing = game_text.choice_state(confirm_return) },
			input_event_handlers = { { pattern = 'b[jp]', go = cancel_return } },
			exiting_state = function(self)
				box.close(self)
				self.text_main:clear_text()
				self.verdict.confirming = false
			end,
		},
	},
	exiting_state = function(self)
		self.background:set_presentation_origin(0,0)
		self.skip_hint.visible = false
		self.verdict.owner.visible = false
	end,
}

local octagon<const> = function(draw, x, y, r, color)
	local s<const> = r*0.42
	draw:quad(x-s,y-r,x+s,y-r,x-r,y-s,x+r,y-s,color)
	draw:rect(x-r,y-s,x+r,y+s,color)
	draw:quad(x-r,y+s,x+r,y+s,x-s,y+r,x+s,y+r,color)
end

local seal<const> = function(draw, age, letter)
	local land<const> = smoothstep(age/8)
	local x<const> = 207
	local y<const> = 136-180*(1-land)
	local r<const> = 26+22*(1-land)
	draw:quad(x-16,y+12,x,y+12,x-24,y+42,x-6,y+36,wax)
	draw:quad(x,y+12,x+16,y+12,x+6,y+36,x+24,y+42,wax)
	draw:triangle(x-16,y+18,x-7,y+18,x-17,y+38,theme.gold)
	draw:triangle(x+7,y+18,x+16,y+18,x+17,y+38,theme.gold)
	octagon(draw,x,y+3,r+2,shadow)
	octagon(draw,x,y,r+2,theme.gold)
	octagon(draw,x,y,r,wax)
	octagon(draw,x,y,r-4,shadow)
	local size<const> = r/5.5
	for row = 1, 5 do
		local top<const> = y+(row-3.5)*size
		for col = 1, 5 do
			if letter[row] & (1 << (5-col)) ~= 0 then
				local left<const> = x+(col-3.5)*size
				draw:rect(left,top,left+size,top+size,theme.gold)
			end
		end
	end
	if age >= 8 and age < 20 then
		local burst<const> = (age-8)/12
		for i = 0, 7 do
			local angle<const> = i*math.pi/4
			local dx<const> = math.cos(angle)
			local dy<const> = math.sin(angle)
			draw:line(x+dx*(28+24*burst),y+dy*(28+24*burst),x+dx*(42+10*burst),y+dy*(42+10*burst),theme.gold)
		end
	end
end

function verdict.draw(book, draw)
	local frame<const> = book.frame
	local ending<const> = endings[book.rank]
	local x<const> = -208*(1-smoothstep(frame/18))
	draw:quad(x,0,x+206,0,x,187,x+186,187,shadow)
	draw:quad(x+6,4,x+200,4,x+6,184,x+180,184,theme.gold)
	draw:quad(x+9,7,x+197,7,x+9,181,x+177,181,paper)
	draw:rect(x+14,7,x+16,181,0xffdbac74)
	draw:quad(x,16,x+186,16,x,37,x+177,37,wax)
	heading:draw(draw,x+85-heading.width//2,23,paper)
	draw:rect(x+134,26,x+149,27,theme.gold)
	draw:rect(x+163,26,x+173,27,theme.gold)
	draw:quad(x+156,20,x+160,26,x+152,26,x+156,32,theme.gold)
	draw:rect(x+20,26,x+35,27,theme.gold)
	for i = 1, #rows do
		local age<const> = frame-16-(i-1)*10
		if age >= 0 then
			local score<const> = book.stats[rows[i]]
			local left<const> = x+24-184*(1-smoothstep(age/6))
			local y<const> = 48+23*(i-1)
			local tint<const> = score < 0 and wax or theme.blue
			names[i]:draw(draw,left,y,theme.ink)
			draw:rect(left+62,y+2,left+110,y+6,0xffd9be98)
			draw:rect(left+62,y+2,left+62+math.abs(score)*book.scale*smoothstep(age/10),y+6,tint)
			local amount<const> = book.values[i]
			amount:draw(draw,left+141-amount.width,y,tint)
		end
	end
	if frame >= 61 and not book.confirming then
		local left<const> = x+18-180*(1-smoothstep((frame-61)/9))
		draw:quad(left,141,left+156,141,left,166,left+148,166,theme.ink)
		total_label:draw(draw,left+9,150,theme.cyan)
		book.total:draw(draw,left+144-book.total.width,150,theme.gold)
	end
	local y<const> = 240-61*smoothstep(frame/18)
	draw:rect(0,y,320,y+61,theme.ink)
	draw:rect(0,y,320,y+2,theme.gold)
	if book.confirming then return end
	if frame >= stamp_frame then seal(draw,frame-stamp_frame,ending.letter) end
	if frame >= stamp_frame+8 then
		ending.title:draw(draw,12,185,theme.gold)
		if book.epilogue then
			for i = 1, #ending.lines do ending.lines[i]:draw(draw,12,187+i*10,theme.white) end
		else
			ending.range:draw(draw,12,204,paper)
		end
	end
	if frame == last_frame then
		local prompt<const> = book.epilogue and done or more
		prompt:draw(draw,298-prompt.width,y+49,theme.cyan)
	end
end

return verdict
