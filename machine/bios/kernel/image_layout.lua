module<const>

struct immutable_image_operands
	magic: u32 -- F:4
	byte_count: u32
	flags: u32
	functions: addr -- F:8
	function_count: u32 -- F:9
	constants: addr -- F:10
	constants_count: u32 -- F:11
	global_names: addr -- F:12
	global_count: u32 -- F:13
	system_names: addr -- F:14
	system_count: u32 -- F:15
	string_buckets: addr -- F:16
	string_bucket_count: u32 -- F:17
	rodata: addr
	rodata_size: u32
	data_source: addr
	data_size: u32
	data_target: addr
	bss_target: addr
	bss_size: u32
	text: addr
	text_bytes: u32
	init_function: addr
	types: addr
	type_count: u32
	signatures: addr
	signature_count: u32
	manifest: addr
	manifest_bytes: u32
end


return { header_bytes = 116, magic = 0x32334c42 }
