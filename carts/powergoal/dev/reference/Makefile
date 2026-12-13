CC ?= cc
AR ?= ar
CFLAGS ?= -O2 -std=c11 -Wall -Wextra -Werror
CPPFLAGS += -Ilogic
NATIVE_DIR := build/native
CORE_NAMES := recovered_input recovered_movement recovered_animation recovered_ball_control recovered_ball_launch recovered_geometry recovered_player recovered_walk_animation recovered_sound_commands recovered_contact recovered_field recovered_keeper_animation recovered_keeper recovered_match recovered_announcement recovered_presentation recovered_selection recovered_ai recovered_ai_support recovered_ai_actions recovered_ai_animation recovered_aerial recovered_ground_action recovered_player_reaction recovered_contact_action recovered_restart recovered_high_ball recovered_goal_actor recovered_keeper_state6 recovered_goal_result recovered_camera recovered_keeper_route recovered_field_action recovered_front_ball recovered_official_contact recovered_near_action recovered_foul
CORE_OBJECTS := $(addprefix $(NATIVE_DIR)/,$(addsuffix .o,$(CORE_NAMES)))
CORE_HEADERS := $(wildcard logic/*.h)

.PHONY: all clean preview
all: $(NATIVE_DIR)/libpowergoal_core.a $(NATIVE_DIR)/replay-ball

$(NATIVE_DIR):
	mkdir -p $@

$(NATIVE_DIR)/%.o: logic/%.c $(CORE_HEADERS) | $(NATIVE_DIR)
	$(CC) $(CPPFLAGS) $(CFLAGS) -c $< -o $@

$(NATIVE_DIR)/libpowergoal_core.a: $(CORE_OBJECTS)
	$(AR) rcs $@ $^

$(NATIVE_DIR)/replay-ball: examples/replay_ball.c $(NATIVE_DIR)/libpowergoal_core.a
	$(CC) $(CPPFLAGS) $(CFLAGS) $< $(NATIVE_DIR)/libpowergoal_core.a -o $@

preview: $(NATIVE_DIR)/libpowergoal_preview.so

$(NATIVE_DIR)/libpowergoal_preview.so: preview/native_demo.c preview/match_host.inc preview/team_host.inc preview/team_goal_host.inc preview/team_camera_host.inc preview/team_near_host.inc preview/team_foul_host.inc $(addprefix logic/,$(addsuffix .c,$(CORE_NAMES))) $(CORE_HEADERS) | $(NATIVE_DIR)
	$(CC) $(CPPFLAGS) $(CFLAGS) -fPIC -shared $(filter %.c,$^) -o $@

clean:
	rm -f $(CORE_OBJECTS) $(NATIVE_DIR)/libpowergoal_core.a $(NATIVE_DIR)/replay-ball $(NATIVE_DIR)/libpowergoal_preview.so
