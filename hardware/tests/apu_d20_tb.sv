`timescale 1ps/1ps
// Limit vectors, not characterised pad/board delays. All times in ps.
module apu_d20_tb #(
    parameter SKEW = 2000, TX = 26524, RX = 24524, RELEASE = 27524,
    parameter ROM_ROUTE = 54149, ROM_ACCESS = 120000, ROM_RELEASE = 49000
);
    localparam PERIOD = 29525, SETUP = 3000, HOLD = 1000;
    reg clk = 0;
    always begin #(PERIOD/2) clk = 1; #(PERIOD-PERIOD/2) clk = 0; end
    reg reset_n = 1, boot_socket, socket;
    reg [1:0] fitted;
    reg [9:0] frame_clock;
    reg [25:0] request_line;
    reg request_valid;
    wire [6:0] request_index, response_index;
    wire launch, response_valid;
    wire [63:0] response_data;
    wire [1:0] vsel;
    wire vclk, vreq, vfitted_n;
    wire [15:0] tx_data;
    wire tx_oe;
    tri [15:0] ad;
    wire card_clk, card_req;
    wire [2:0] driving;
    assign #(SKEW) card_clk = vclk;
    assign #(TX) card_req = vreq;
    assign #(TX, RELEASE) driving[2] = tx_oe;
    assign #(TX, TX, RELEASE) ad = tx_oe ? tx_data : 16'bz;

    cart_d20_select u1(.clk(clk), .reset_n(reset_n), .boot_socket(boot_socket),
        .vfitted_n(~fitted), .vsel(vsel), .selected_vfitted_n(vfitted_n));
    apu_d20_port u4(.clk(clk), .reset_n(reset_n), .frame_clock(frame_clock),
        .launch(launch), .request_index(request_index), .request_valid(request_valid),
        .request_line(request_line), .response_valid(response_valid),
        .response_index(response_index), .response_data(response_data),
        .vclk(vclk), .vreq(vreq), .vfitted_n(vfitted_n),
        .ad_in(ad), .ad_out(tx_data), .ad_oe(tx_oe));

    wire [1:0] card_oe, rom_oe;
    wire [1:0] rom_ce [0:1];
    wire [25:0] rom_line [0:1];
    wire [63:0] rom_data [0:1];
    for (genvar s = 0; s < 2; s = s + 1) begin: slot
        wire [15:0] card_data;
        cart_d20_port card(.vclk(card_clk), .vsel(vsel[s] && fitted[s]),
            .vreq(card_req), .ad_in(ad), .ad_out(card_data), .ad_oe(card_oe[s]),
            .rom_line(rom_line[s]), .rom_ce(rom_ce[s]), .rom_oe(rom_oe[s]), .rom_data(rom_data[s]));
        d20_rom_model #(.SOCKET(s), .ROUTE(ROM_ROUTE), .ACCESS(ROM_ACCESS),
            .RELEASE(ROM_RELEASE)) rom(.line(rom_line[s]), .rom_ce(rom_ce[s]),
                .rom_oe(rom_oe[s]), .data(rom_data[s]));
        assign #(RX, RELEASE) driving[s] = card_oe[s];
        assign #(RX, RX, RELEASE) ad = card_oe[s] ? card_data : 16'bz;
    end

    // Measure both electrical ownership (even for identical words) and
    // the aperture at each input. A value check alone misses a late edge.
    time ad_change, req_change, ad_sample, req_sample;
    time rom_change [0:1], rom_sample [0:1];
    always @(driving) if (reset_n && (driving & (driving - 1'b1)) != 0)
        $fatal(1, "AD contention at %0t: %b", $time, driving);
    always @(ad) begin
        if (reset_n && $time - ad_sample < HOLD) $fatal(1, "AD hold at %0t", $time);
        ad_change = $time;
    end
    always @(card_req) begin
        if (reset_n && $time - req_sample < HOLD) $fatal(1, "VREQ hold at %0t", $time);
        req_change = $time;
    end
    for (genvar s = 0; s < 2; s = s + 1) begin: aperture
        always @(rom_data[s]) begin
            if (reset_n && $time - rom_sample[s] < HOLD) $fatal(1, "ROM hold at %0t", $time);
            rom_change[s] = $time;
        end
    end

    integer frame, k, phase, beat, requests, replies, beats, last;
    reg [25:0] lines [0:80];
    reg [80:0] valid;
    reg [63:0] expected;
    reg checking = 0;
    wire fitted_card = fitted[socket];
    always @(posedge card_clk) if (checking && fitted_card) begin
        if (phase == 3 && driving !== 0)
            $fatal(1, "U4 did not release before card turn at edge %0d", frame_clock);
        req_sample = $time;
        if ($time - req_change < SETUP || card_req !== (phase == 1))
            $fatal(1, "VREQ at edge %0d", frame_clock);
        if (phase == 1 || phase == 2) begin
            ad_sample = $time;
            if ($time - ad_change < SETUP || driving !== 3'b100)
                $fatal(1, "address setup at edge %0d", frame_clock);
            if (ad !== (phase == 1 ? lines[k][15:0] : {4'b0, k == 0, valid[k], lines[k][25:16]}))
                $fatal(1, "address/control at edge %0d: %h", frame_clock, ad);
        end
        if (phase == 0 && k > 0 && valid[k-1]) begin
            rom_sample[socket] = $time;
            if ($time - rom_change[socket] < SETUP || rom_data[socket] !== expected)
                $fatal(1, "ROM capture at edge %0d: %h expected %h", frame_clock, rom_data[socket], expected);
        end
    end

    task automatic run_frame(input integer pattern);
        integer i;
        reg [15:0] tag;
        begin
            // Odd stride permutes the address window; switch dies every
            // request. Include both limits and equal offsets in two mirrors.
            for (i = 0; i <= 80; i = i + 1) begin
                lines[i] = (i * 26'h12b653d) ^ (pattern * 26'h3186afb);
                lines[i][20] = i[0];
                valid[i] = i < 80 && (pattern < 2 || (pattern == 2 && i%5 >= 2));
            end
            if (pattern == 0) begin
                lines[79] = 26'h3ffffff;
            end
            if (pattern == 2) lines[4] = lines[2] ^ 26'h3e00000;
            requests = 0; replies = 0; beats = 0; last = -1;
            for (i = 0; i < 768; i = i + 1) begin
                @(negedge clk);
                frame_clock = i;
                checking = 1;
                phase = i >= 70 && i <= 717 ? (i-70)%8 : -1;
                k = phase < 0 ? 0 : (i-70)/8;
                // Poison non-launch inputs including drain validity.
                request_valid = phase != 0 || k == 80 || valid[k];
                request_line = phase == 0 ? lines[k] : 26'bx;
                if (k > 0) begin
                    tag = 16'hd210 | (socket << 7) | (lines[k-1][20] << 6) | lines[k-1][19:16];
                    expected = fitted_card ? {~tag, ~lines[k-1][15:0], tag, lines[k-1][15:0]} : 64'hffffffffffffffff;
                end
                @(posedge clk);
                if (phase == 0 && driving !== 0)
                    $fatal(1, "card did not release before U4 turn at edge %0d", i);
                if (launch !== (phase == 0 && k < 80) || (launch && request_index !== k))
                    $fatal(1, "launch at edge %0d", i);
                if (launch && request_valid) requests = requests + 1;
                if (phase >= 4 && k > 0 && valid[k-1]) begin
                    beat = phase-4;
                    if (fitted_card) begin
                        ad_sample = $time;
                        if ($time - ad_change < SETUP || driving !== (3'b001 << socket)
                            || ad !== expected[16*beat +: 16])
                            $fatal(1, "AD capture edge %0d line %0d beat %0d: %h", i, k-1, beat, ad);
                        beats = beats + 1;
                    end
                end
                #(SKEW+1);
                if (vsel !== (2'b01 << socket) || vfitted_n !== !fitted_card ||
                    vreq !== (phase == 0) || tx_oe !== (phase == 0 || phase == 1))
                    $fatal(1, "U1/U4 pins at edge %0d", i);
                if (card_oe !== ((phase >= 3 && phase <= 6 && k > 0 && valid[k-1] && fitted_card)
                        ? (2'b01 << socket) : 2'b00))
                    $fatal(1, "card OE at edge %0d", i);
                if (rom_oe !== ((phase >= 2 && valid[k] && fitted_card) ? (2'b01 << socket) : 2'b00)
                        || rom_ce[!socket] !== 0
                        || rom_ce[socket] !== (rom_oe[socket] ? (2'b01 << lines[k][20]) : 2'b00)
                        || (rom_oe[socket] && rom_line[socket] !== lines[k]))
                    $fatal(1, "ROM address/select at edge %0d", i);
                if (response_valid !== (phase == 7 && k > 0 && valid[k-1]))
                    $fatal(1, "response strobe at edge %0d", i);
                if (response_valid) begin
                    if (response_index !== k-1 || response_data !== expected)
                        $fatal(1, "response at edge %0d: %0d %h", i, response_index, response_data);
                    replies = replies + 1;
                    last = i;
                end
            end
            checking = 0;
            if (requests != replies || beats != (fitted_card ? 4*requests : 0)
                || (pattern < 2 && (replies != 80 || last != 717)))
                $fatal(1, "request/reply totals");
            $display("socket=%0d fitted=%b pattern=%0d requests=%0d beats=%0d responses=%0d last=%0d",
                socket, fitted, pattern, requests, beats, replies, last);
        end
    endtask

    task automatic boot(input reg selected, input reg [1:0] straps);
        begin
            @(negedge clk);
            reset_n = 0;
            frame_clock = 0;
            socket = selected;
            boot_socket = selected;
            fitted = straps;
            repeat (3) @(negedge clk);
            if (driving !== 0 || vsel !== 0 || response_valid !== 0 || rom_oe !== 0)
                $fatal(1, "reset retained a driver or request");
            reset_n = 1;
            @(posedge clk);
            #1 boot_socket = !selected;
        end
    endtask

    initial begin
        if ($test$plusargs("trace")) begin
            $dumpfile("build/tests/apu-d20.vcd");
            $dumpvars(0, apu_d20_tb);
        end
        $display("ps period=%0d skew=%0d tx=%0d rx=%0d release=%0d setup=%0d hold=%0d ROM route/access/release=%0d/%0d/%0d",
            PERIOD, SKEW, TX, RX, RELEASE, SETUP, HOLD, ROM_ROUTE, ROM_ACCESS, ROM_RELEASE);
        for (frame = 0; frame < 2; frame = frame + 1) begin
            boot(frame[0], 2'b11);
            run_frame(0);
            run_frame(1);
            run_frame(2);
            run_frame(3);
            // Withdraw VSEL while the card drives the previous line and
            // the next ROM group is active. Restart with an empty frame.
            fork: interrupt
                run_frame(0);
                begin
                    wait (frame_clock == 82);
                    @(posedge clk);
                    #(SKEW+2);
                    disable interrupt;
                end
            join
            checking = 0;
            boot(frame[0], 2'b11);
            run_frame(3);
            boot(frame[0], frame ? 2'b01 : 2'b10);
            run_frame(0);
        end
        $display("PASS D20");
        $finish;
    end
endmodule
