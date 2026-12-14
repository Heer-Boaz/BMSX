`timescale 1ns/1ps
// U4. frame_clock is the edge about to execute (0..767). The descriptor
// owner supplies a line address only on launch; no SYS/CAD handshake.
module apu_d20_port (
    input wire clk, reset_n,
    input wire [9:0] frame_clock,
    output wire launch,
    output wire [6:0] request_index,
    input wire request_valid,
    input wire [25:0] request_line,
    output wire vclk,
    output reg vreq,
    input wire vfitted_n,
    input wire [15:0] ad_in,
    output reg [15:0] ad_out,
    output reg ad_oe,
    output reg response_valid,
    output reg [6:0] response_index,
    output reg [63:0] response_data
);
    wire [9:0] offset = frame_clock - 10'd70;
    wire [2:0] phase = offset[2:0];
    wire window = offset < 10'd648;
    assign request_index = offset[9:3];
    assign launch = reset_n && offset < 10'd640 && phase == 0;
    assign vclk = clk;

    reg [11:0] high_beat;
    reg pending, returning;
    wire [15:0] sample_word = vfitted_n ? 16'hffff : ad_in;

    always @(posedge clk or negedge reset_n) begin
        if (!reset_n) begin
            vreq <= 0;
            ad_oe <= 0;
            pending <= 0;
            returning <= 0;
            response_valid <= 0;
        end else begin
            vreq <= window && phase == 0;
            ad_oe <= window && phase < 2;
            response_valid <= 0;
            if (window) case (phase)
                0: begin
                    ad_out <= request_line[15:0];
                    high_beat <= {offset == 0, launch && request_valid, request_line[25:16]};
                    returning <= pending;
                    pending <= launch && request_valid;
                end
                1: ad_out <= {4'b0, high_beat};
                4: if (returning) response_data[15:0] <= sample_word;
                5: if (returning) response_data[31:16] <= sample_word;
                6: if (returning) response_data[47:32] <= sample_word;
                7: if (returning) begin
                    response_data[63:48] <= sample_word;
                    response_index <= request_index - 1'b1;
                    response_valid <= 1;
                end
            endcase
        end
    end
endmodule
