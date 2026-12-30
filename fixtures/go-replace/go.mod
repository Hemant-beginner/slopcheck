module example.com/demo

go 1.22

require (
	github.com/gin-gonic/gin v1.9.1
	github.com/pkg/errors v0.9.1
)

replace github.com/gin-gonic/gin => github.com/gin-gonic/ginn v1.9.1

replace (
	github.com/pkg/errors => ../local-errors
)
