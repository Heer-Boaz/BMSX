module<const>

struct value_pair_words
	payload: u32
	tag: u32
end

struct closure_record
	kind: u32 -- S:63 N:21-22
	gray: u32 -- S:64 N:23
	prototype: addr -- S:73 N:24
	code: addr
end

struct closure_tail
	params: u32 -- S:77 N:28
	stack: u32 -- S:78 N:29
	flags: u32 -- S:79 N:30
	descriptors: addr -- S:80 N:31
	count: u32 -- S:81 N:32
end

return {
	nil_tag = 0,
	false_tag = 1,
	true_tag = 2,
	integer_tag = 3,
	float_tag = 4,
	string_tag = 5,
	table_tag = 6,
	closure_tag = 7,
	thread_tag = 9,
	dead_key_tag = 10,
	code_tag = 12,
	record_tag = 13,
	array_tag = 14,
}
