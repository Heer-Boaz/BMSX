`timescale 1ns/1ps
// Card ASIC. VREQ, not a local free-running divider, marks every low beat.
// The ROM address holds through +8, independent of the next low latch.
// The fitted groups are powers of two. Decode their chip selects before
// the address latch so a bank change cannot pulse the previous group's CE.
module cart_d20_port #(
    parameter integer DIE_ADDRESS_BITS = 20,
    parameter integer GROUPS = 2
) (
    input wire vclk, vsel, vreq,
    input wire [15:0] ad_in,
    output reg [15:0] ad_out,
    output reg ad_oe,
    output reg [25:0] rom_line,
    output reg [GROUPS-1:0] rom_ce,
    output reg rom_oe,
    input wire [63:0] rom_data
);
    reg [2:0] phase;
    reg [15:0] low_address;
    reg [63:0] return_line;
    reg return_valid;
    wire [25:0] address = {ad_in[9:0], low_address};

    always @(posedge vclk or negedge vsel) begin
        if (!vsel) begin
            phase <= 0;
            ad_oe <= 0;
            rom_ce <= 0;
            rom_oe <= 0;
            return_valid <= 0;
        end else if (vreq) begin
            low_address <= ad_in;
            phase <= 1;
        end else if (phase != 0) begin
            phase <= phase + 1'b1;
            case (phase)
                1: begin
                    rom_line <= address;
                    rom_ce <= ad_in[10] << ((address >> DIE_ADDRESS_BITS) & (GROUPS-1));
                    rom_oe <= ad_in[10];
                    if (ad_in[11]) return_valid <= 0;
                end
                2: begin
                    ad_oe <= return_valid;
                    ad_out <= return_line[15:0];
                end
                3: ad_out <= return_line[31:16];
                4: ad_out <= return_line[47:32];
                5: ad_out <= return_line[63:48];
                6: ad_oe <= 0;
                7: begin
                    if (rom_oe) return_line <= rom_data;
                    return_valid <= rom_oe;
                    rom_ce <= 0;
                    rom_oe <= 0;
                end
            endcase
        end
    end
endmodule
