-- let polymorphism
main = print (let id2 x = x in (id2 1, [id2 'a']))
