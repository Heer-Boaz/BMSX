`timescale 1ns/1ps
// Real CORE RAM fabric and two shared-pin ISSI pairs.
// cpu_private is an internal execution-owner tag, not a guest-writable address.
// The fixed 4 MiB bank is a physical candidate, not a selected VM capacity,
// allocation policy, completed CPU top, or ASIC timing/board qualification.
module core_private_ram_integration_tb;
 reg clk=0;always #14.763 clk=~clk;
 reg reset_n=1,power_reset_n=1;
 reg [2:0] req_valid=0,req_write=0,req_hold=0;
 reg [95:0] req_address=0,req_wdata=0,req_access=0;
 wire [2:0] req_ready,rsp_valid,rsp_timeout;wire [95:0] rsp_rdata,rsp_fault_code;
 wire memory_ready;tri [31:0] md,sys_ad;tri1 sys_ready_n;
 wire [9:0] ma;wire mras_n,mras_private_n,mwe_n,moe_n,moe_private_n;wire [3:0] mcas_n;
 reg fault_shared_oe=0;integer inject_shared_oe=0;
 reg direct_private=0;
 core_memory_system core(.geo_raw_memory(1'b1),.cpu_private(direct_private),.clk(clk),.reset_n(reset_n),.power_reset_n(power_reset_n),
  .cpu_local_withdraw(1'b0),.cpu_local_withdrawn(),.req_valid(req_valid),.req_write(req_write),.req_hold(req_hold),
  .req_ready(req_ready),.req_address(req_address),.req_wdata(req_wdata),.req_access(req_access),
  .req_size_bytes({3{3'd4}}),.req_bus_signals(24'h000100),.req_data_timeout_enable(3'd0),
  .req_be_n(12'd0),.req_data_wait_last(54'd0),.rsp_valid(rsp_valid),.rsp_timeout(rsp_timeout),
  .rsp_rdata(rsp_rdata),.rsp_fault_code(rsp_fault_code),.memory_ready(memory_ready),.block_locked(),
  .sys_bus_busy(),.sys_bus_request(),.sys_bus_owned(1'b1),.sys_ad(sys_ad),.sys_ready_n(sys_ready_n),
  .sys_as_n(),.sys_rd_n(),.sys_wr_n(),.sys_be_n(),.cs_rom_n(),.cs_io_n(),.cs_gpu_n(),.cs_pcrtc_n(),.cs_apu_n(),
  .ma(ma),.md(md),.mras_n(mras_n),.mras_private_n(mras_private_n),.mwe_n(mwe_n),.moe_n(moe_n),.moe_private_n(moe_private_n),.mcas_n(mcas_n),
  .local_valid(),.cart_valid(),.local_ready(1'b0),.cart_ready(1'b0),.local_write(),.cart_write(),
  .local_address(),.local_wdata(),.local_access(),.cart_address(),.cart_wdata(),.cart_access(),
  .cart_size_bytes(),.cart_data_timeout_enable(),.cart_data_wait_last(),.local_be_n(),.cart_be_n(),
  .local_bus_signals(),.cart_bus_signals(),.local_rsp_valid(1'b0),.cart_rsp_valid(1'b0),.cart_rsp_timeout(1'b0),
  .local_rdata(32'd0),.local_fault_code(32'd0),.cart_rdata(32'd0),.cart_fault_code(32'd0));
 is41lv16100_pair_model public_bank(.clk(clk),.power_reset_n(power_reset_n),.ma(ma),.md(md),
  .ras_n(mras_n),.cas_n(mcas_n),.we_n(mwe_n),.oe_n(moe_n));
 is41lv16100_pair_model private_bank(.clk(clk),.power_reset_n(power_reset_n),.ma(ma),.md(md),
  .ras_n(mras_private_n),.cas_n(mcas_n),.we_n(mwe_n),.oe_n(fault_shared_oe ? moe_n : moe_private_n));
 reg [2:0] direct_valid=0,direct_write=0;reg [95:0] direct_address=0,direct_data=0;
 always @* begin
  req_valid=direct_valid;req_write=direct_write;req_hold=0;req_address=direct_address;req_wdata=direct_data;req_access=0;
 end
 always @(posedge clk) if(reset_n && power_reset_n)begin
  if(!mras_n && !mras_private_n && (mcas_n!==4'b0 || !mwe_n || !moe_n || !moe_private_n))
   $fatal(1,"both banks selected outside legal CBR");
  if(!mras_n && !mras_private_n && md!==32'bz)
   $fatal(1,"shared data bus driven during simultaneous refresh");
 end
 task automatic access(input integer client,input bit domain,input bit writing,input [31:0] address,
   input [31:0] data,input [31:0] expected);
  begin
   @(negedge clk);if(client==0)direct_private=domain;
   direct_valid[client]=1;direct_write[client]=writing;
   direct_address[client*32+:32]=address;direct_data[client*32+:32]=data;
   do @(posedge clk);while(!req_ready[client]);
   @(negedge clk);direct_valid[client]=0;direct_write[client]=0;
   if(client==0)direct_private=!domain; // prove captured tag survives a change after admission
   while(!rsp_valid[client])@(negedge clk);
   if(rsp_timeout[client] || rsp_fault_code[client*32+:32]!==0 ||
      (!writing && rsp_rdata[client*32+:32]!==expected))
    $fatal(1,"client %0d bank %0d addr %h data %h expected %h fault %h",client,domain,address,
     rsp_rdata[client*32+:32],expected,rsp_fault_code[client*32+:32]);
  end
 endtask
 always @(posedge clk) if(reset_n && fault_shared_oe && !mras_n && mras_private_n && !moe_n && (^md)===1'bx)
  $fatal(1,"EDO retained output causes inter-bank data contention");
 initial begin
  if($value$plusargs("FAULT_SHARED_OE=%d",inject_shared_oe)) begin end
  #2;power_reset_n=0;reset_n=0;#3;power_reset_n=1;repeat(3)@(negedge clk);#300000;reset_n=1;wait(memory_ready);repeat(2)@(negedge clk);
  if(public_bank.refreshes<8 || private_bank.refreshes<8)$fatal(1,"both-bank initialization missing");
  access(0,0,1,32'h0c040000,32'h13579bdf,0);
  access(0,1,1,32'h00040000,32'h2468ace0,0);
  access(0,0,0,32'h0c040000,0,32'h13579bdf);
  access(0,1,0,32'h00040000,0,32'h2468ace0);
  if(inject_shared_oe)fault_shared_oe=1;
  access(1,0,0,32'h0c040000,0,32'h13579bdf);
  access(2,0,0,32'h0c040000,0,32'h13579bdf);
  if(public_bank.words[20'h10000]!==32'h13579bdf || private_bank.words[20'h10000]!==32'h2468ace0)
   $fatal(1,"physical bank alias");
  access(1,0,1,32'h0c040024,32'h11223344,0);
  access(2,0,0,32'h0c040024,0,32'h11223344);
  // Reset after a private write is admitted and RAS is asserted. The legal
  // physical pulse must complete; reset cancels response, not the write.
  @(negedge clk);direct_private=1;direct_valid[0]=1;direct_write[0]=1;
  direct_address[31:0]=32'h00040040;direct_data[31:0]=32'hcafed00d;
  do @(posedge clk);while(!req_ready[0]);@(negedge clk);direct_valid[0]=0;
  @(negedge mras_private_n);#2;reset_n=0;
  if(mras_private_n || rsp_valid!=0)$fatal(1,"reset truncated private word or leaked response");
  #1000;
  if(private_bank.words[20'h10010]!==32'hcafed00d)$fatal(1,"admitted private write not finished across reset");
  if(!mras_n || !mras_private_n || !moe_n || !moe_private_n || !mwe_n || md!==32'bz)$fatal(1,"not at safe idle after reset");
  #3;reset_n=1;wait(memory_ready);repeat(2)@(negedge clk);
  access(0,1,0,32'h00040040,0,32'hcafed00d);
  // Hold system reset across a complete 16ms physical retention interval.
  @(negedge clk);reset_n=0;
  begin: retention
   integer public_before,private_before;
   public_before=public_bank.refreshes;private_before=private_bank.refreshes;
   #17000000;
   if(public_bank.refreshes-public_before<1024 || private_bank.refreshes-private_before<1024)
    $fatal(1,"reset stopped a bank refresh");
  end
  #3;reset_n=1;wait(memory_ready);repeat(2)@(negedge clk);
  access(0,0,0,32'h0c040000,0,32'h13579bdf);
  access(0,1,0,32'h00040000,0,32'h2468ace0);
  access(0,1,0,32'h00040040,0,32'hcafed00d);
  $display("PASS real CORE dual-bank pins: CPU/DMA/GEO isolation, simultaneous CBR, reset write completion and 17ms retention");
  $finish;
 end
 initial begin #25000000;$fatal(1,"watchdog");end
endmodule
