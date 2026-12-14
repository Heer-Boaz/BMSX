`timescale 1ps/1ps
// 16 MiB mirrored card: two groups of four x16 dies. Address, CE and OE
// must each have settled. A selected group can start driving immediately,
// well before the data is valid; release is a separate constraint.
module d20_rom_model #(
    parameter SOCKET = 0,
    parameter ROUTE = 54149,
    parameter ACCESS = 120000,
    parameter RELEASE = 49000
) (
    input wire [25:0] line,
    input wire [1:0] rom_ce,
    input wire rom_oe,
    output tri [63:0] data
);
    wire [19:0] address;
    wire oe;
    assign #(ROUTE) address = line[19:0];
    assign #(ROUTE) oe = rom_oe;
    wire [19:0] word;
    wire oe_ready;
    assign #(ACCESS) word = address;
    assign #(ACCESS, 0) oe_ready = oe;
    wire [1:0] driving;
    for (genvar bank = 0; bank < 2; bank = bank + 1) begin: group
        wire ce, ce_ready;
        assign #(ROUTE) ce = rom_ce[bank];
        assign #(ACCESS, 0) ce_ready = ce;
        assign #(0, RELEASE) driving[bank] = ce && oe;
        wire [15:0] tag = {8'hd2, SOCKET[0], bank[0], 2'b01, word[19:16]};
        wire [63:0] contents = {~tag, ~word[15:0], tag, word[15:0]};
        assign data = driving[bank] ? (ce_ready && oe_ready ? contents : 64'bx) : 64'bz;
    end
    always @(driving) if (&driving) $fatal(1, "both V banks driving on socket %d", SOCKET);
endmodule
