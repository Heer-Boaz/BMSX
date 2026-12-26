`timescale 1ns/1ps
// Pipelined one-circuit PCRTC sample reader. Each accepted input reserves one
// of 32 ordered result slots. One tagged 32-bit read is issued to the existing
// per-circuit GFX scheduler, which guarantees in-order responses on that
// circuit's lane.
// Registered descriptors and input-independent tags survive request/result
// stalls. Completed samples retire in input order and remain valid on stall.
//
// Two instances connect to the two scheduler lanes; their clocks and beam,
// composition and output pacing belong to their owners. SRAM read instants
// are not DAC sample instants and this datapath does not create a framebuffer
// snapshot or decide ordering against concurrent renderer writes. Reservation
// rings and fetch/consumer separation follow professional video DMA practice:
// https://github.com/enjoy-digital/litex/blob/master/litex/soc/cores/video.py
module gfx_pcrtc_sample_pipeline (
 input wire clk,reset_n,
 input wire req_valid,output wire req_ready,input wire [31:0] req_x,req_y,
 output wire mem_req_valid,input wire mem_req_ready,output wire [18:0] mem_req_address,
 output wire [4:0] mem_req_tag,
 input wire mem_rsp_valid,output wire mem_rsp_ready,input wire [31:0] mem_rsp_data,input wire [4:0] mem_rsp_tag,
 output wire rsp_valid,input wire rsp_ready,output wire [31:0] rsp_rgba
);
 // One 16-bit word per pixel at (1024*y+x) modulo the 2^20-word memory; x is
 // not wrapped within its line. Two words share one 32-bit SRAM word.
 wire [19:0] address={req_y[9:0],10'd0}+req_x[19:0];
 reg [4:0] head,tail,issue_head;
 reg [5:0] count,unissued;
 reg [19:0] addr[0:31];
 reg [31:0] rgba[0:31];
 reg [31:0] done;
 wire pop=rsp_valid && rsp_ready;
 wire push=req_valid && req_ready;
 wire has_issue=unissued!=0;
 wire issue_word=mem_req_valid && mem_req_ready;
 wire [4:0] result_slot=mem_rsp_tag;
 wire [15:0] half=addr[result_slot][0] ? mem_rsp_data[31:16] : mem_rsp_data[15:0];
 wire [7:0] red5={half[4:0],half[4:2]},green5={half[9:5],half[9:7]},blue5={half[14:10],half[14:12]};
 assign req_ready=reset_n && (count<32 || pop);
 assign rsp_valid=reset_n && count!=0 && done[head];
 assign rsp_rgba=rgba[head];
 assign mem_req_valid=reset_n && has_issue;
 assign mem_req_address=addr[issue_head][19:1];
 assign mem_req_tag=issue_head;
 assign mem_rsp_ready=reset_n;
 always @(posedge clk or negedge reset_n) begin
  if(!reset_n) begin
   head<=0;tail<=0;issue_head<=0;count<=0;unissued<=0;done<=0;
  end else begin
   case({push,pop}) 2'b10:count<=count+1'b1;2'b01:count<=count-1'b1;endcase
   case({push,issue_word}) 2'b10:unissued<=unissued+1'b1;2'b01:unissued<=unissued-1'b1;endcase
   if(pop) begin done[head]<=0;head<=head+1'b1;end
   if(push) begin addr[tail]<=address;tail<=tail+1'b1;end
   if(issue_word) issue_head<=issue_head+1'b1;
   if(mem_rsp_valid && mem_rsp_ready) begin
    rgba[result_slot]<={half[15]?8'h80:8'h00,blue5,green5,red5};done[result_slot]<=1;
   end
  end
 end
endmodule
