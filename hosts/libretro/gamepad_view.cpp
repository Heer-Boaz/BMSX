#include "gamepad_view.h"
#include "common/rect.h"
#include "key_names.h"
#include "marked_button.h"
#include <algorithm>
#include <cstdlib>
#include <limits>

namespace bmsx {

// The ring lies around the image, two pixels wide.
struct PadShape { const char* imgid; const char* ring; i32 width, height; };

using Button = InputControllerGamepadButtonBit;
constexpr u32 kPanelColor = 0xe8070b10u, kTitleColor = 0xff5bc6ffu, kWhiteColor = 0xffffffffu, kTextColor = 0xffefefefu;
constexpr u32 kDarkColor = 0xff070b10u, kButtonColor = 0xff54586au, kHubColor = 0xff4a4e5eu;
constexpr u32 kSelectedColor = 0xff5bc6ffu, kTextButtonColor = 0xff46525eu, kChangedColor = 0xffffa020u, kLineColor = 0xffc8ccd8u;

constexpr PadShape kFace{"pad_face", "pad_face_ring", 15, 15};
constexpr PadShape kShoulder{"pad_shoulder", "pad_shoulder_ring", 32, 11};
constexpr PadShape kSlot{"pad_slot", "pad_slot_ring", 17, 13};
constexpr PadShape kName{"pad_name", "pad_name_ring", 41, 13};
constexpr PadShape kArm{"pad_arm", "pad_arm_ring", 13, 14};
constexpr PadShape kSideArm{"pad_arm_side", "pad_arm_side_ring", 14, 13};

// Where each button is on the gamepad, by its middle, what it is called and the shape that shows it as an action.
struct PadButton {
	Button button;
	const PadShape& shape;
	i32 x, y;
	const char* name;
	const char* label;
	u32 color = kButtonColor, labelColor = kWhiteColor;
	bool flipH = false, flipV = false;
	const PadShape& action = kFace;
};

struct Place { i32 x, y; };
constexpr size_t kLinePoints = 4;
// A wide action keeps to the outer side of its column.
enum class Align : u8 { Left, Middle, Right };
struct Callout { Align align; i32 x, y; std::array<Place, kLinePoints> line; };

namespace {
constexpr size_t kButtonCount = HostGamepadView::ButtonCount;
// BMSX names the buttons by position, this gamepad has A on the right and B at the bottom.
constexpr std::array<PadButton, kButtonCount> kPadButtons{{
	{.button = Button::B, .shape = kFace, .x = 146, .y = 46, .name = "A", .label = "A", .color = 0xffe0202cu},
	{.button = Button::A, .shape = kFace, .x = 132, .y = 60, .name = "B", .label = "B", .color = 0xfff0c020u, .labelColor = kDarkColor},
	{.button = Button::Y, .shape = kFace, .x = 132, .y = 32, .name = "X", .label = "X", .color = 0xff2468e8u},
	{.button = Button::X, .shape = kFace, .x = 118, .y = 46, .name = "Y", .label = "Y", .color = 0xff1f9a3fu},
	{.button = Button::LeftBumper, .shape = kShoulder, .x = 38, .y = 5, .name = "L", .label = "L"},
	{.button = Button::RightBumper, .shape = kShoulder, .x = 129, .y = 5, .name = "R", .label = "R"},
	{.button = Button::Up, .shape = kArm, .x = 36, .y = 33, .name = "UP", .label = "↑"},
	{.button = Button::Down, .shape = kArm, .x = 36, .y = 59, .name = "DOWN", .label = "↓", .flipV = true},
	{.button = Button::Left, .shape = kSideArm, .x = 23, .y = 46, .name = "LEFT", .label = "←"},
	{.button = Button::Right, .shape = kSideArm, .x = 49, .y = 46, .name = "RIGHT", .label = "→", .flipH = true},
	{.button = Button::Select, .shape = kSlot, .x = 66, .y = 46, .name = "SELECT", .label = "SELECT", .action = kName},
	{.button = Button::Start, .shape = kSlot, .x = 92, .y = 46, .name = "START", .label = "START", .action = kName},
}};
constexpr i32 kPadWidth = 168, kBodyTop = 9, kHalfWidth = kPadWidth / 2;
constexpr i32 kHubLeft = 30, kHubTop = 40, kHubSize = 13, kDiscLeft = 104, kDiscTop = 18, kNameTop = 55;
constexpr i32 kPadding = 6, kGap = 5, kRing = 2, kKeyHeight = 11, kKeyPadding = 3;

constexpr size_t padIndex(Button button) {
	size_t index = 0;
	while (kPadButtons[index].button != button) ++index;
	return index;
}

// The gamepad stands between two columns with what its buttons do, and two of them below it. A line leads from there to the button.
constexpr i32 kAreaWidth = 240, kAreaHeight = 120, kPadLeft = (kAreaWidth - kPadWidth) / 2, kPadTop = 14, kRowHeight = 20;
constexpr std::array<Callout, kButtonCount> makeCallouts() {
	constexpr std::array<Button, 5> left{Button::LeftBumper, Button::Up, Button::Left, Button::Down, Button::Right};
	constexpr std::array<Button, 5> right{Button::RightBumper, Button::Y, Button::B, Button::A, Button::X};
	// Where the line of each row bends, and where it ends; the right side is its mirror image.
	struct Line { i32 bendX, endX, endY; };
	constexpr std::array<Line, 5> lines{{{48, 57, 19}, {52, 65, 45}, {44, 51, 59}, {52, 65, 72}, {64, 88, 68}}};
	std::array<Callout, kButtonCount> callouts{};
	for (size_t row = 0; row < lines.size(); ++row) {
		const i32 y = static_cast<i32>(row) * kRowHeight + 10;
		const auto [bendX, endX, endY] = lines[row];
		callouts[padIndex(left[row])] = {Align::Left, 7, y, {{{17, y}, {bendX, y}, {bendX, y}, {endX, endY}}}};
		callouts[padIndex(right[row])] = {Align::Right, kAreaWidth - 8, y,
			{{{kAreaWidth - 17, y}, {kAreaWidth - bendX, y}, {kAreaWidth - bendX, y}, {kAreaWidth - endX, endY}}}};
	}
	callouts[padIndex(Button::Select)] = {Align::Middle, 92, 112, {{{92, 104}, {92, 98}, {102, 88}, {102, 77}}}};
	callouts[padIndex(Button::Start)] = {Align::Middle, 138, 112, {{{138, 104}, {138, 98}, {128, 88}, {128, 77}}}};
	return callouts;
}
constexpr auto kCallouts = makeCallouts();

i32 calloutX(const Callout& callout, const PadShape& shape) {
	const i32 wider = (shape.width - kFace.width) >> 1;
	return callout.align == Align::Left ? callout.x + wider : callout.align == Align::Right ? callout.x - wider : callout.x;
}

// The middles of all that can be selected on the page: the buttons, and the two below them.
constexpr i32 kReset = kButtonCount, kBack = kButtonCount + 1;
constexpr std::array<Place, kButtonCount + 2> makePlaces() {
	std::array<Place, kButtonCount + 2> places{};
	for (size_t index = 0; index < kButtonCount; ++index) places[index] = {kPadLeft + kPadButtons[index].x, kPadTop + kPadButtons[index].y};
	places[kReset] = {172, kAreaHeight + kGap + 7};
	places[kBack] = {218, kAreaHeight + kGap + 7};
	return places;
}
constexpr auto kPlaces = makePlaces();

// The dialog shows the buttons in the order of kPadButtons, each in the shape of an action.
constexpr i32 kChoicesWidth = 132, kChoicesHeight = 66, kCancel = kButtonCount;
constexpr std::array<Place, kButtonCount + 1> kChoicePlaces{{
	{11, 11}, {33, 11}, {55, 11}, {77, 11}, {99, 11}, {121, 11},
	{11, 33}, {33, 33}, {55, 33}, {77, 33},
	{22, 55}, {66, 55}, {kChoicesWidth - 23, kChoicesHeight + kGap + 7},
}};

// The nearest place that way, or -1; one straight ahead goes before one to the side.
i32 nearestPlace(std::span<const Place> places, i32 from, i32 stepX, i32 stepY) {
	const Place start = places[static_cast<size_t>(from)];
	i32 nearest = -1, nearestDistance = std::numeric_limits<i32>::max();
	for (size_t index = 0; index < places.size(); ++index) {
		const i32 x = places[index].x - start.x, y = places[index].y - start.y;
		const i32 ahead = x * stepX + y * stepY;
		if (ahead <= 0) continue;
		const i32 distance = ahead + 2 * std::abs(x * stepY + y * stepX);
		if (distance < nearestDistance) {
			nearestDistance = distance;
			nearest = static_cast<i32>(index);
		}
	}
	return nearest;
}

void configureRect(RectRenderSubmission& rect, f32 z, u32 color) {
	rect.kind = RectRenderKind::Fill;
	rect.area.z = z;
	rect.color = color;
	rect.layer = Layer2D::IDE;
}
void configureImage(HostImageRenderSubmission& image, f32 z, const char* imgid) {
	image.imgid = imgid;
	image.pos.z = z;
	image.layer = Layer2D::IDE;
}
void placeImage(HostImageRenderSubmission& image, i32 x, i32 y) {
	image.pos.x = static_cast<f32>(x); image.pos.y = static_cast<f32>(y);
}
void placeLabel(GlyphRenderSubmission& label, BFont& font, i32 x, i32 y) {
	label.font = &font;
	label.x = static_cast<f32>(x); label.y = static_cast<f32>(y);
}
bool covers(const HostImageRenderSubmission& image, const PadShape& shape, i32 x, i32 y) {
	return x >= image.pos.x && x < image.pos.x + shape.width && y >= image.pos.y && y < image.pos.y + shape.height;
}
u32 lighter(u32 color) {
	const auto channel = [color](u32 shift) { return std::min(255u, ((color >> shift) & 0xffu) * 3u / 2u + 40u) << shift; };
	return 0xff000000u | channel(16) | channel(8) | channel(0);
}
// The arms of the d-pad share images; the shape of an action is never turned.
void turnImage(HostImageRenderSubmission& image, const PadButton& button, const PadShape& shape) {
	const bool turned = &shape == &button.shape;
	image.flip.flip_h = turned && button.flipH; image.flip.flip_v = turned && button.flipV;
}
}

PadButtonDrawing::PadButtonDrawing(f32 z) {
	configureImage(image, z, kFace.imgid);
	configureLabel(label, z + 1.0f, kWhiteColor);
}

void PadButtonDrawing::layout(const PadButton& button, const PadShape& shape, i32 x, i32 y, BFont& font, bool held) {
	image.imgid = shape.imgid;
	turnImage(image, button, shape);
	image.colorize = held ? lighter(button.color) : button.color;
	placeImage(image, x - (shape.width >> 1), y - (shape.height >> 1));
	// A slot has its name below it.
	setLabelText(label, &shape == &kSlot ? "" : button.label);
	label.color = held ? kDarkColor : button.labelColor;
	placeLabel(label, font, x - (textWidth(font, label.items[0]) >> 1), y - (static_cast<i32>(font.lineHeight()) >> 1) + 1);
}

KeyDrawing::KeyDrawing() {
	configureRect(border, 922.0f, kChangedColor);
	configureRect(rect, 923.0f, kTextColor);
	configureLabel(label, 924.0f, kDarkColor);
}

i32 KeyDrawing::layout(const char* name, const Callout& callout, i32 left, i32 top, BFont& font, bool held, u32 borderColor) {
	setLabelText(label, name);
	const i32 width = textWidth(font, label.items[0]) + 2 * kKeyPadding;
	const i32 keyLeft = left + (callout.align == Align::Left ? 0 : callout.align == Align::Right ? kAreaWidth - width : callout.x - (width >> 1));
	const i32 keyTop = top + callout.y - (kKeyHeight >> 1);
	write_rect_bounds(rect.area, keyLeft, keyTop, keyLeft + width, keyTop + kKeyHeight);
	rect.color = held ? kSelectedColor : kTextColor;
	placeLabel(label, font, keyLeft + kKeyPadding, keyTop + ((kKeyHeight - static_cast<i32>(font.lineHeight()) + 1) >> 1));
	write_rect_bounds(border.area, keyLeft - kRing, keyTop - kRing, keyLeft + width + kRing, keyTop + kKeyHeight + kRing);
	border.color = borderColor;
	return callout.align == Align::Left ? keyLeft + width + kRing : callout.align == Align::Right ? keyLeft - kRing : left + callout.line[0].x;
}

TextButton::TextButton(f32 z, std::string_view text) {
	configureRect(rect, z, kTextButtonColor);
	configureLabel(label, z + 1.0f, kTextColor);
	setLabelText(label, text);
}

i32 TextButton::width(BFont& font) const { return textWidth(font, label.items[0]) + 2 * kPadding; }

void TextButton::layout(i32 left, i32 top, BFont& font, bool selected) {
	write_rect_bounds(rect.area, left, top, left + width(font), top + HEIGHT);
	rect.color = selected ? kSelectedColor : kTextButtonColor;
	label.color = selected ? kDarkColor : kTextColor;
	placeLabel(label, font, left + kPadding, top + ((HEIGHT - static_cast<i32>(font.lineHeight()) + 1) >> 1));
}

HostGamepadView::HostGamepadView() : m_buttons(ButtonCount, PadButtonDrawing(923.0f)), m_actions(ButtonCount, PadButtonDrawing(923.0f)),
	m_choices(ButtonCount, PadButtonDrawing(928.0f)), m_reset(921.0f, "RESET"), m_back(921.0f, "BACK"), m_cancel(928.0f, "CANCEL") {
	configureRect(m_panel, 920.0f, kPanelColor);
	configureLabel(m_title, 921.0f, kTitleColor);
	for (auto& half : m_halves) configureImage(half, 921.0f, "pad_snes_half");
	m_halves[1].flip.flip_h = true;
	configureImage(m_disc, 922.0f, "pad_snes_disc");
	configureRect(m_hub, 922.0f, kHubColor);
	for (auto& name : m_names) configureLabel(name, 923.0f, kDarkColor);
	setLabelText(m_names[0], "SELECT");
	setLabelText(m_names[1], "START");
	for (auto& line : m_lines) {
		line.points.resize(kLinePoints * 2);
		line.z = 922.0f;
		line.layer = Layer2D::IDE;
	}
	for (auto& ring : m_changedRings) configureImage(ring, 923.0f, kFace.ring);
	configureImage(m_selectedRing, 925.0f, kFace.ring);
	configureImage(m_selectedActionRing, 925.0f, kFace.ring);
	configureRect(m_dialogBorder, 926.0f, kSelectedColor);
	configureRect(m_dialogPanel, 927.0f, kDarkColor);
	configureLabel(m_dialogTitle, 928.0f, kTitleColor);
	configureLabel(m_choiceName, 928.0f, kTextColor);
	configureImage(m_choiceRing, 930.0f, kFace.ring);
}

void HostGamepadView::open(GamepadRemap& remap) {
	m_gamepad = &remap;
	m_keyboard = nullptr;
	open("GAMEPAD BUTTONS");
}

void HostGamepadView::open(KeyboardRemap& remap) {
	m_gamepad = nullptr;
	m_keyboard = &remap;
	open("KEYBOARD BUTTONS");
}

void HostGamepadView::open(const char* title) {
	setLabelText(m_title, title);
	m_selected = static_cast<i32>(padIndex(Button::A));
	m_choice = -1;
}

void HostGamepadView::move(i32 stepX, i32 stepY) {
	if (asksKey()) return;
	const i32 next = m_choice >= 0 ? nearestPlace(kChoicePlaces, m_choice, stepX, stepY) : nearestPlace(kPlaces, m_selected, stepX, stepY);
	if (next >= 0) select(next);
}

void HostGamepadView::select(i32 target) {
	if (m_choice >= 0) m_choice = target;
	else m_selected = target;
}

bool HostGamepadView::activate() {
	if (m_choice >= 0) {
		if (m_choice != kCancel) m_gamepad->assign(kPadButtons[static_cast<size_t>(m_selected)].button, kPadButtons[static_cast<size_t>(m_choice)].button);
		m_choice = -1;
	} else if (m_selected == kBack) return false;
	else if (m_selected == kReset) {
		if (m_keyboard != nullptr) m_keyboard->reset();
		else m_gamepad->reset();
	} else if (m_keyboard != nullptr) m_choice = kCancel;
	else m_choice = static_cast<i32>(padIndex(m_gamepad->target(kPadButtons[static_cast<size_t>(m_selected)].button)));
	return true;
}

void HostGamepadView::assignKey(u8 usage) {
	m_keyboard->assign(kPadButtons[static_cast<size_t>(m_selected)].button, usage);
	m_choice = -1;
}

bool HostGamepadView::goBack() {
	const bool asking = m_choice >= 0;
	m_choice = -1;
	return asking;
}

i32 HostGamepadView::targetAt(i32 x, i32 y) const {
	const auto inside = [x, y](const auto& button) { return point_in_rect(static_cast<f32>(x), static_cast<f32>(y), button.rect.area); };
	if (m_choice >= 0) {
		if (inside(m_cancel)) return kCancel;
		if (asksKey()) return -1;
		for (size_t index = 0; index < ButtonCount; ++index) if (covers(m_choices[index].image, kPadButtons[index].action, x, y)) return static_cast<i32>(index);
		return -1;
	}
	if (inside(m_reset)) return kReset;
	if (inside(m_back)) return kBack;
	for (size_t index = 0; index < ButtonCount; ++index) {
		if (covers(m_buttons[index].image, kPadButtons[index].shape, x, y)
			|| (m_keyboard != nullptr ? inside(m_keys[index]) : covers(m_actions[index].image, kFace, x, y))) return static_cast<i32>(index);
	}
	return -1;
}

void HostGamepadView::update(const RectBounds& bounds, BFont& font, BFont& nameFont, u32 held) {
	const i32 lineHeight = static_cast<i32>(font.lineHeight());
	const i32 width = kAreaWidth + 2 * kPadding;
	const i32 height = lineHeight + kAreaHeight + TextButton::HEIGHT + 2 * kGap + 2 * kPadding;
	const i32 panelLeft = (static_cast<i32>(bounds.left + bounds.right) - width) >> 1, panelTop = (static_cast<i32>(bounds.top + bounds.bottom) - height) >> 1;
	write_rect_bounds(m_panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
	const i32 left = panelLeft + kPadding, top = panelTop + kPadding + lineHeight + kGap;
	const i32 padLeft = left + kPadLeft, padTop = top + kPadTop;
	placeLabel(m_title, font, left, panelTop + kPadding);
	placeImage(m_halves[0], padLeft, padTop + kBodyTop);
	placeImage(m_halves[1], padLeft + kHalfWidth, padTop + kBodyTop);
	placeImage(m_disc, padLeft + kDiscLeft, padTop + kDiscTop);
	write_rect_bounds(m_hub.area, padLeft + kHubLeft, padTop + kHubTop, padLeft + kHubLeft + kHubSize, padTop + kHubTop + kHubSize);
	for (size_t index = 0; index < m_names.size(); ++index) {
		const PadButton& slot = kPadButtons[padIndex(index == 0 ? Button::Select : Button::Start)];
		placeLabel(m_names[index], nameFont, padLeft + slot.x - (textWidth(nameFont, m_names[index].items[0]) >> 1), padTop + kNameTop);
	}
	const i32 rowTop = top + kAreaHeight + kGap, backLeft = left + kAreaWidth - m_back.width(font);
	m_back.layout(backLeft, rowTop, font, m_selected == kBack);
	m_reset.layout(backLeft - kGap - m_reset.width(font), rowTop, font, m_selected == kReset);

	m_commandCount = 0;
	queue(m_panel);
	queue(m_title);
	for (const auto& half : m_halves) queue(half);
	queue(m_disc);
	queue(m_hub);
	for (const auto& name : m_names) queue(name);
	for (size_t index = 0; index < ButtonCount; ++index) {
		const PadButton& place = kPadButtons[index];
		const Callout& callout = kCallouts[index];
		const bool down = (held & (1u << static_cast<u32>(place.button))) != 0u, selected = static_cast<i32>(index) == m_selected;
		const bool changed = m_keyboard != nullptr ? m_keyboard->isChanged(place.button) : m_gamepad->target(place.button) != place.button;
		PolyRenderSubmission& line = m_lines[index];
		for (size_t at = 0; at < kLinePoints; ++at) {
			line.points[at * 2] = static_cast<f32>(left + callout.line[at].x);
			line.points[at * 2 + 1] = static_cast<f32>(top + callout.line[at].y);
		}
		line.color = selected ? kSelectedColor : changed ? kChangedColor : kLineColor;
		queue(line);
		m_buttons[index].layout(place, place.shape, padLeft + place.x, padTop + place.y, font, down);
		queue(m_buttons[index]);
		if (m_keyboard != nullptr) {
			line.points[0] = static_cast<f32>(m_keys[index].layout(KEY_NAMES[m_keyboard->usage(place.button)], callout, left, top, font, down,
				selected ? kSelectedColor : changed ? kChangedColor : 0u));
			queue(m_keys[index]);
			continue;
		}
		const PadButton& action = kPadButtons[padIndex(m_gamepad->target(place.button))];
		const i32 actionX = left + calloutX(callout, action.action);
		m_actions[index].layout(action, action.action, actionX, top + callout.y, font, down);
		queue(m_actions[index]);
		if (changed) queueRing(m_changedRings[index], action, action.action, actionX, top + callout.y, kChangedColor);
	}
	queue(m_reset);
	queue(m_back);
	if (m_selected >= kReset) return;
	const PadButton& place = kPadButtons[static_cast<size_t>(m_selected)];
	queueRing(m_selectedRing, place, place.shape, padLeft + place.x, padTop + place.y, kSelectedColor);
	if (m_gamepad != nullptr) {
		const PadButton& action = kPadButtons[padIndex(m_gamepad->target(place.button))];
		const Callout& callout = kCallouts[static_cast<size_t>(m_selected)];
		queueRing(m_selectedActionRing, action, action.action, left + calloutX(callout, action.action), top + callout.y, kSelectedColor);
	}
	if (m_choice >= 0) queueDialog(bounds, font, place);
}

void HostGamepadView::queueDialog(const RectBounds& bounds, BFont& font, const PadButton& button) {
	const i32 lineHeight = static_cast<i32>(font.lineHeight());
	const i32 choicesHeight = asksKey() ? 0 : kChoicesHeight;
	const i32 width = kChoicesWidth + 2 * kPadding;
	const i32 height = lineHeight + choicesHeight + TextButton::HEIGHT + 2 * kGap + 2 * kPadding;
	// On the other side than the button, which stays in sight.
	const i32 panelLeft = button.x < kHalfWidth ? static_cast<i32>(bounds.right) - width - kGap : static_cast<i32>(bounds.left) + kGap;
	const i32 panelTop = (static_cast<i32>(bounds.top + bounds.bottom) - height) >> 1;
	write_rect_bounds(m_dialogBorder.area, panelLeft - 1, panelTop - 1, panelLeft + width + 1, panelTop + height + 1);
	write_rect_bounds(m_dialogPanel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
	queue(m_dialogBorder);
	queue(m_dialogPanel);
	const i32 left = panelLeft + kPadding, top = panelTop + kPadding + lineHeight + kGap;
	setLabelText(m_dialogTitle, asksKey() ? std::string("PRESS A KEY FOR ") + button.name : std::string("CHANGE ") + button.name + " TO");
	placeLabel(m_dialogTitle, font, left, panelTop + kPadding);
	queue(m_dialogTitle);
	for (size_t index = 0; !asksKey() && index < ButtonCount; ++index) {
		const auto [x, y] = kChoicePlaces[index];
		m_choices[index].layout(kPadButtons[index], kPadButtons[index].action, left + x, top + y, font, false);
		queue(m_choices[index]);
	}
	const i32 rowTop = top + choicesHeight + kGap;
	m_cancel.layout(left + kChoicesWidth - m_cancel.width(font), rowTop, font, m_choice == kCancel);
	queue(m_cancel);
	if (m_choice == kCancel) return;
	const PadButton& chosen = kPadButtons[static_cast<size_t>(m_choice)];
	const auto [x, y] = kChoicePlaces[static_cast<size_t>(m_choice)];
	queueRing(m_choiceRing, chosen, chosen.action, left + x, top + y, kSelectedColor);
	setLabelText(m_choiceName, chosen.name);
	placeLabel(m_choiceName, font, left, static_cast<i32>(m_cancel.label.y));
	queue(m_choiceName);
}

void HostGamepadView::queue(const RectRenderSubmission& rect) {
	m_commandKinds[m_commandCount] = Host2DKind::Rect; m_commandRefs[m_commandCount++].rect = &rect;
}
void HostGamepadView::queue(const GlyphRenderSubmission& glyphs) {
	m_commandKinds[m_commandCount] = Host2DKind::Glyphs; m_commandRefs[m_commandCount++].glyphs = &glyphs;
}
void HostGamepadView::queue(const HostImageRenderSubmission& image) {
	m_commandKinds[m_commandCount] = Host2DKind::Img; m_commandRefs[m_commandCount++].img = &image;
}
void HostGamepadView::queue(const PolyRenderSubmission& poly) {
	m_commandKinds[m_commandCount] = Host2DKind::Poly; m_commandRefs[m_commandCount++].poly = &poly;
}
void HostGamepadView::queue(const PadButtonDrawing& drawing) {
	queue(drawing.image);
	queue(drawing.label);
}
void HostGamepadView::queue(const KeyDrawing& key) {
	if (key.border.color != 0u) queue(key.border);
	queue(key.rect);
	queue(key.label);
}
void HostGamepadView::queue(const TextButton& button) {
	queue(button.rect);
	queue(button.label);
}
void HostGamepadView::queueRing(HostImageRenderSubmission& image, const PadButton& button, const PadShape& shape, i32 x, i32 y, u32 color) {
	image.imgid = shape.ring;
	image.colorize = color;
	turnImage(image, button, shape);
	placeImage(image, x - (shape.width >> 1) - kRing, y - (shape.height >> 1) - kRing);
	queue(image);
}

} // namespace bmsx
