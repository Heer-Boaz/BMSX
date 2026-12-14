`timescale 1ns/1ps
// U1 samples the boot socket once. The two straps have separate board pull-ups.
module cart_d20_select (
    input wire clk, reset_n, boot_socket,
    input wire [1:0] vfitted_n,
    output reg [1:0] vsel,
    output wire selected_vfitted_n
);
    always @(posedge clk or negedge reset_n) begin
        if (!reset_n) vsel <= 0;
        else if (vsel == 0) vsel <= boot_socket ? 2'b10 : 2'b01;
    end
    assign selected_vfitted_n = vsel[1] ? vfitted_n[1] : vfitted_n[0];
endmodule
